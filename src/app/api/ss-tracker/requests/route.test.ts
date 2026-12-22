import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * POST /api/ss-tracker/requests: sample managers only, the caller's own lab
 * view (another lab's is read-only), rows re-read on the server, every row's
 * sample checked before a send. The loader and Graph are mocked; the send
 * service runs for real on the in-memory database stand-in.
 */

const state = vi.hoisted(() => ({
  user: { id: 'user-1', email: 'anderson@wolthers.com' } as { id: string; email: string } | null,
  manager: true,
  scope: { ownLabId: 'lab-santos' as string | null, isGlobal: false, isHq: true },
  rows: [] as unknown[],
  /** Samples the caller may not write in (labWriteBlock answers with a message). */
  blocked: new Set<string>(),
  db: null as any,
}))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => state.db }))
vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user }, error: null }) } }),
}))
vi.mock('@/lib/auth/sample-access', () => ({
  isStaffSampleManager: async () => state.manager,
  canUserManageSample: vi.fn(async () => ({ allowed: state.manager })),
}))
vi.mock('@/lib/auth/lab-scope', async (orig) => {
  const real = await orig<typeof import('@/lib/auth/lab-scope')>()
  return {
    ...real,
    loadLabScope: async () => state.scope,
    labWriteBlock: vi.fn(async (_db: unknown, _user: string, sampleId: string) =>
      (state.blocked.has(sampleId) ? real.OTHER_LAB_WRITE_ERROR : null)),
  }
})
vi.mock('@/lib/ss-tracker/load', () => ({ loadTrackerRows: vi.fn(async () => state.rows) }))
vi.mock('@/lib/graph/send', () => ({ sendMail: vi.fn() }))

import { HOUSE_CC } from '@/lib/approval-notification/resolve-panels'
import { labWriteBlock } from '@/lib/auth/lab-scope'
import { sendMail } from '@/lib/graph/send'
import { loadTrackerRows } from '@/lib/ss-tracker/load'
import { fakeDb, type Row } from '@/lib/ss-tracker/__fixtures__/fake-db'
import type { SsRow } from '@/lib/ss-tracker/types'
import { POST } from './route'

const QC = 'qualitycontrol@wolthers.com'

const row = (rowKey: string, over: Partial<SsRow> = {}): SsRow => ({
  rowKey, contractKey: 'c:k1', shipmentId: 'leg-1', pssSampleId: 'p1', laboratoryId: 'lab-santos',
  legIndex: 1, legCount: 1, linkedToSys: true, shipMonth: '2026-12', contractLabel: '43163/26',
  clientId: 'cl1', clientName: 'Ahold', clientRef: '4500012345', sellerRef: 'S-77', quality: 'Brazil NY 2/3 17/18 fine cup',
  shipperId: 'sh1', shipperName: 'Cooxupe', bags: 320, containersExpected: 1, ssReceived: 0, ssRejected: 0,
  containerNumbers: [], vessel: 'MSC Anna', etd: '2026-12-28', etdActual: false, booking: 'BK1',
  milestone: null, milestoneAt: null, logisticsAskedOn: null, otherLegs: [],
  pss: [{ certificateNumber: 'SAG-011995/26', rejected: false, cuppedOn: null, decidedOn: null, reason: null }],
  approvedOnNth: 1, stuffing: null, nextStep: null, requests: [], nextNth: { stuffing: 1, send_ss: 1 }, events: [],
  tab: 'ask', finished: null, finishedOn: null, closedReason: null, stateKey: null,
  ...over,
})

const ticked = (id: string, purposes: string[], name: string | null = null): Row => ({
  id, company_id: 'sh1', email: `${id}@shipper.com.br`, name, nickname: null, role: null, is_primary: false,
  is_group: false, routing_purposes: purposes, owner_lab_id: null, is_active: true,
})

function seed(contacts: Row[] = [ticked('ana', ['qc_certificates'], 'Ana Souza'), ticked('bruno', ['invoices'], 'Bruno Lima')]) {
  return fakeDb({
    profiles: [{ id: 'user-1', full_name: 'Anderson Silva', email: 'anderson@wolthers.com', email_signature_html: null }],
    laboratories: [{ id: 'lab-santos', type: 'hq', name: 'Santos Lab', address: 'Rua do Comercio 10', city: 'Santos', zip_code: '11010-000' }],
    companies: [{ id: 'sh1', preferred_language: 'en', country: 'Brazil', state: 'SP' }],
    contacts,
    email_messages: [],
    ss_requests: [],
  })
}

const post = (body: unknown, url = '/api/ss-tracker/requests') =>
  POST({ nextUrl: new URL(url, 'http://localhost'), json: async () => body } as any)

const sendBody = (over: Record<string, unknown> = {}) => ({
  action: 'send', kind: 'stuffing', rowKeys: ['r1'], to: ['ana@shipper.com.br'], cc: [QC], subject: '', ...over,
})

beforeEach(() => {
  state.user = { id: 'user-1', email: 'anderson@wolthers.com' }
  state.manager = true
  state.scope = { ownLabId: 'lab-santos', isGlobal: false, isHq: true }
  state.rows = [row('r1')]
  state.blocked = new Set()
  state.db = seed()
  vi.mocked(loadTrackerRows).mockClear()
  vi.mocked(labWriteBlock).mockClear()
  vi.mocked(sendMail).mockReset()
  vi.mocked(sendMail).mockResolvedValue(null)
})

describe('POST /api/ss-tracker/requests', () => {
  it('401 without a user, 403 for a user who does not manage samples', async () => {
    state.user = null
    expect((await post(sendBody())).status).toBe(401)
    state.user = { id: 'user-1', email: 'anderson@wolthers.com' }
    state.manager = false
    expect((await post(sendBody())).status).toBe(403)
    expect(loadTrackerRows).not.toHaveBeenCalled()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('400 for a body that is not a request', async () => {
    const res = await post({ action: 'mail', kind: 'stuffing', rowKeys: ['r1'] })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_body' })
    expect(loadTrackerRows).not.toHaveBeenCalled()
  })

  it('403 from another lab\'s read-only view, before anything is read', async () => {
    const res = await post(sendBody(), '/api/ss-tracker/requests?lab=lab-bue')
    expect(res.status).toBe(403)
    expect(loadTrackerRows).not.toHaveBeenCalled()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('400 mixed_shippers when rows of two shippers are posted', async () => {
    state.rows = [row('r1'), row('r2', { shipperId: 'sh2', shipperName: 'Eisa' })]
    const res = await post(sendBody({ rowKeys: ['r1', 'r2'] }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'mixed_shippers' })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('400 mixed_labs when rows of two laboratories are posted, before anything is drafted or sent', async () => {
    state.scope = { ownLabId: null, isGlobal: true, isHq: true }
    state.rows = [row('r1'), row('r2', { laboratoryId: 'lab-bue', pssSampleId: 'p-bue' })]
    const res = await post(sendBody({ kind: 'send_ss', rowKeys: ['r1', 'r2'] }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'mixed_labs' })
    expect(sendMail).not.toHaveBeenCalled()
    expect(state.db.inserts).toEqual([])
  })

  it('a confined lab reads its own rows only: another lab\'s row key is unknown to it', async () => {
    state.scope = { ownLabId: 'lab-bue', isGlobal: false, isHq: false }
    state.rows = [row('c:k7|leg-7', { laboratoryId: 'lab-bue', pssSampleId: 'p-bue' })]
    const res = await post(sendBody({ rowKeys: ['r1'] }))
    expect(loadTrackerRows).toHaveBeenCalledWith(state.db, expect.objectContaining({ labId: 'lab-bue', confined: true }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'unknown_row' })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('403 when a confined-lab user sends for another lab\'s row', async () => {
    state.scope = { ownLabId: 'lab-bue', isGlobal: false, isHq: false }
    state.rows = [row('r1', { pssSampleId: 'p-santos' })]
    state.blocked = new Set(['p-santos'])
    const res = await post(sendBody())
    expect(res.status).toBe(403)
    expect(labWriteBlock).toHaveBeenCalledWith(expect.anything(), 'user-1', 'p-santos')
    expect(sendMail).not.toHaveBeenCalled()
    expect(state.db.inserts).toEqual([])
  })

  it('400 when To is empty or an address is invalid', async () => {
    let res = await post(sendBody({ to: [' '] }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'empty_to' })

    res = await post(sendBody({ to: ['ana@shipper.com.br'], cc: ['docs@shipper.com.br),'] }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_address', addresses: ['docs@shipper.com.br),'] })

    // No To posted and nobody ticked: nothing is filled in, so nothing goes out.
    state.db = seed([ticked('sales', ['invoices'])])
    res = await post(sendBody({ to: undefined }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'empty_to' })
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('preview returns noTaggedContacts true and an empty To for a shipper with no ticked contacts', async () => {
    state.db = seed([ticked('sales', ['invoices'])])
    const res = await post({ action: 'preview', kind: 'stuffing', rowKeys: ['r1'] })
    expect(res.status).toBe(200)
    const draft = await res.json()
    expect(draft).toMatchObject({ noTaggedContacts: true, to: [], cc: [QC, HOUSE_CC], shipperName: 'Cooxupe', nth: 1, lang: 'en' })
    expect(draft.html).toContain('43163/26')
    expect(sendMail).not.toHaveBeenCalled()
    expect(state.db.inserts).toEqual([])
  })

  it('preview fills To from a contact ticked for shipping documents, in the language asked for', async () => {
    state.db = seed([ticked('docs', ['shipping_documents'])])
    const res = await post({ action: 'preview', kind: 'send_ss', rowKeys: ['r1'], lang: 'pt' })
    const draft = await res.json()
    expect(draft).toMatchObject({ to: ['docs@shipper.com.br'], noTaggedContacts: false, lang: 'pt', kind: 'send_ss' })
    expect(draft.text).toContain('Santos Lab')
  })

  it('computes nth from the database, not the request body', async () => {
    state.rows = [row('r1', { nextNth: { stuffing: 2, send_ss: 1 } })]
    const res = await post(sendBody({ nth: 7, nextNth: { stuffing: 7 }, rows: [{ rowKey: 'r1', nextNth: { stuffing: 7 } }] }))
    expect(res.status).toBe(200)
    const out = await res.json()
    expect(out).toEqual({ ok: true, batchId: expect.any(String), nth: 2 })
    expect(state.db.inserts.find((i: { table: string }) => i.table === 'ss_requests').rows[0].nth).toBe(2)
    expect(vi.mocked(sendMail).mock.calls[0][0].subject).toBe('Stuffing date / Cooxupe for Ahold / Contract no. 43163/26')
  })

  it('sends on behalf of the signed-in user with the body built on the server and head office copied', async () => {
    const res = await post(sendBody({ html: '<p>typed in the browser</p>', subject: 'Stuffing date for 43163/26' }))
    expect(res.status).toBe(200)
    const params = vi.mocked(sendMail).mock.calls[0][0]
    expect(params).toMatchObject({
      mailbox: QC, to: ['ana@shipper.com.br'], cc: [QC, HOUSE_CC], subject: 'Stuffing date for 43163/26',
      senderEmail: 'anderson@wolthers.com', senderName: 'Anderson Silva', saveToSentItems: true, returnIds: true,
    })
    expect(params.bodyHtml).toContain('4500012345')
    expect(params.bodyHtml).not.toContain('typed in the browser')
  })

  it('send: the greeting follows the To that goes out', async () => {
    // Ana is the one ticked contact: alone in To she is greeted by name.
    await post(sendBody())
    expect(vi.mocked(sendMail).mock.calls[0][0].bodyText).toContain('Dear Ana,')

    // Replaced by Bruno: "Dear all,", never Ana's name.
    await post(sendBody({ to: ['bruno@shipper.com.br'] }))
    expect(vi.mocked(sendMail).mock.calls[1][0].to).toEqual(['bruno@shipper.com.br'])
    expect(vi.mocked(sendMail).mock.calls[1][0].bodyText).toContain('Dear all,')
    expect(vi.mocked(sendMail).mock.calls[1][0].bodyHtml).not.toContain('Ana')

    // A colleague added, in Portuguese: the PT "all" greeting.
    await post(sendBody({ lang: 'pt', to: ['ana@shipper.com.br', 'colleague@shipper.com.br'] }))
    expect(vi.mocked(sendMail).mock.calls[2][0].bodyText).toContain('Prezados,')
    expect(vi.mocked(sendMail).mock.calls[2][0].bodyText).not.toContain('Prezado(a) Ana')

    // Ana typed in another case, with spaces: still only Ana, still by name.
    await post(sendBody({ to: [' ANA@Shipper.com.br '] }))
    expect(vi.mocked(sendMail).mock.calls[3][0].bodyText).toContain('Dear Ana,')
  })

  it('preview with a To that differs from the ticked contacts greets all, the prefill unchanged', async () => {
    const plain = await (await post({ action: 'preview', kind: 'stuffing', rowKeys: ['r1'] })).json()
    expect(plain.greeting).toBe('Ana')
    const edited = await (await post({ action: 'preview', kind: 'stuffing', rowKeys: ['r1'], to: ['bruno@shipper.com.br'] })).json()
    expect(edited).toMatchObject({ greeting: 'all', to: ['ana@shipper.com.br'], noTaggedContacts: false })
    expect(edited.text).toContain('Dear all,')
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('502 with the Graph message when the send fails, and nothing logged', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(sendMail).mockRejectedValue(new Error('Graph send: 403 ErrorAccessDenied'))
    const res = await post(sendBody())
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'Graph send: 403 ErrorAccessDenied' })
    expect(state.db.inserts).toEqual([])
    logged.mockRestore()
  })
})
