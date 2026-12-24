import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The request send: recipients from the shipper's ticked contacts of the row's
 * lab, the draft, and the send + its log. Graph is mocked; the database is the
 * in-memory stand-in, which records every insert.
 */

vi.mock('@/lib/graph/send', () => ({ sendMail: vi.fn() }))

import { sendMail } from '@/lib/graph/send'
import { HOUSE_CC } from '@/lib/approval-notification/resolve-panels'
import { fakeDb, type Row } from './__fixtures__/fake-db'
import { cleanRecipients, draftRequest, pickRows, sendRequest, SS_REQUEST_PURPOSES } from './send'
import type { SsRow } from './types'

const QC = 'qualitycontrol@wolthers.com'
const TODAY = '2026-12-21'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const ssRow = (rowKey: string, over: Partial<SsRow> = {}): SsRow => ({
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

const contact = (id: string, over: Row = {}): Row => ({
  id, company_id: 'sh1', email: `${id}@shipper.com.br`, name: null, nickname: null, role: null, is_primary: false,
  is_group: false, routing_purposes: [], owner_lab_id: null, is_active: true, ...over,
})

function tables(contacts?: Row[]): Record<string, Row[]> {
  return {
    laboratories: [
      { id: 'lab-santos', type: 'hq', name: 'Santos Lab', address: 'Rua do Comercio 10', city: 'Santos', zip_code: '11010-000' },
      { id: 'lab-bue', type: 'lab', name: 'Buenaventura Lab', address: null, city: 'Buenaventura', zip_code: '' },
    ],
    companies: [{ id: 'sh1', preferred_language: null, country: 'Brazil', state: 'MG' }],
    contacts: contacts ?? [
      contact('ana', { name: 'Ana Souza', routing_purposes: ['qc_certificates'] }),
      contact('docs', { name: 'Bruno Lima', routing_purposes: ['shipping_documents', 'invoices'] }),
      contact('sales', { name: 'Sales Desk', routing_purposes: ['invoices'] }),            // ticked for neither
      contact('gone', { routing_purposes: ['qc_certificates'], is_active: false }),          // inactive
      contact('diego', { name: 'Diego Ruiz', routing_purposes: ['qc_certificates'], owner_lab_id: 'lab-bue' }), // Buenaventura's own
      contact('staff', { email: 'staff@wolthers.com', routing_purposes: ['qc_certificates'] }), // internal
      contact('other', { company_id: 'sh2', routing_purposes: ['qc_certificates'] }),        // another company
    ],
    email_messages: [],
    ss_requests: [],
  }
}

const sender = { to: ['ana@shipper.com.br'], cc: [QC], subject: '', userId: 'user-1', senderEmail: 'anderson@wolthers.com', senderName: 'Anderson Silva' }
const draftOf = (db: ReturnType<typeof fakeDb>, rows: SsRow[], kind: 'stuffing' | 'send_ss' = 'stuffing') =>
  draftRequest(db as any, rows, kind, { signatureHtml: null, today: TODAY })
const inserted = (db: ReturnType<typeof fakeDb>, table: string): Row[] =>
  db.inserts.filter((i) => i.table === table).flatMap((i) => i.rows)

beforeEach(() => {
  vi.mocked(sendMail).mockReset()
  vi.mocked(sendMail).mockResolvedValue(null)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('pickRows', () => {
  const rows = [ssRow('r1'), ssRow('r2', { contractLabel: '43254/26' }), ssRow('r3', { shipperId: 'sh2', shipperName: 'Eisa' })]

  it('picks the posted rows in the tracker order, each once', () => {
    expect(pickRows(rows, ['r2', 'r1', 'r2'])).toEqual({ rows: [rows[0], rows[1]] })
  })

  it('refuses a key that is not on the tracker, and an empty pick', () => {
    expect(pickRows(rows, ['r1', 'c:elsewhere|leg-9'])).toEqual({ error: 'unknown_row' })
    expect(pickRows(rows, [])).toEqual({ error: 'unknown_row' })
  })

  it('refuses a finished row and a row without a shipper', () => {
    expect(pickRows([...rows, ssRow('r4', { finished: 'received' })], ['r1', 'r4'])).toEqual({ error: 'finished_row' })
    expect(pickRows([...rows, ssRow('r5', { shipperId: null, shipperName: '' })], ['r5'])).toEqual({ error: 'no_shipper' })
  })

  it('refuses rows of two shippers', () => {
    expect(pickRows(rows, ['r1', 'r3'])).toEqual({ error: 'mixed_shippers' })
  })

  it('refuses rows of two laboratories: the lab address and contacts are one lab\'s', () => {
    const bue = ssRow('r6', { laboratoryId: 'lab-bue', pssSampleId: 'p-bue' })
    expect(pickRows([...rows, bue], ['r1', 'r6'])).toEqual({ error: 'mixed_labs' })
    expect(pickRows([...rows, ssRow('r7', { laboratoryId: null })], ['r1', 'r7'])).toEqual({ error: 'mixed_labs' })
    expect(pickRows([...rows, bue], ['r6'])).toEqual({ rows: [bue] })
  })
})

describe('cleanRecipients', () => {
  it('trims, drops blanks, keeps each address once and leaves out of Cc what is in To', () => {
    expect(cleanRecipients([' ana@shipper.com.br ', 'ANA@shipper.com.br', ''], ['Ana@Shipper.com.br', ' qc@x.com', 'qc@X.com']))
      .toEqual({ to: ['ana@shipper.com.br'], cc: ['qc@x.com'] })
  })

  it('names every invalid address', () => {
    expect(cleanRecipients(['ana@shipper.com.br', 'bruno@shipper'], ['docs@shipper.com.br),']))
      .toEqual({ error: 'invalid_address', addresses: ['bruno@shipper', 'docs@shipper.com.br),'] })
  })

  it('refuses an empty To', () => {
    expect(cleanRecipients([' '], ['qc@x.com'])).toEqual({ error: 'empty_to' })
  })
})

describe('draftRequest', () => {
  it('fills To from the shipper\'s contacts ticked QC certificates or Shipping documents, of the row\'s lab', async () => {
    expect(SS_REQUEST_PURPOSES).toEqual(['qc_certificates', 'shipping_documents'])
    const db = fakeDb(tables())
    const draft = await draftOf(db, [ssRow('r1')])
    expect(draft).toMatchObject({
      shipperId: 'sh1', shipperName: 'Cooxupe', clientName: 'Ahold', kind: 'stuffing', nth: 1, lang: 'pt',
      to: ['ana@shipper.com.br', 'docs@shipper.com.br'], cc: [QC, HOUSE_CC], greeting: 'all',
      noTaggedContacts: false, rowKeys: ['r1'],
      subject: 'Stuffing date / Cooxupe for Ahold / Contract no. 43163/26',
    })
    expect(draft.text).toContain('Prezados,')
    expect(draft.text).toContain('43163/26 | S-77 | 4500012345 | Brazil NY 2/3 17/18 fine cup | 320 | MSC Anna | 28/12')
    expect(draft.html).toContain('4500012345')
  })

  it('a shipper with no ticked contacts: To stays empty, noTaggedContacts, nothing filled in', async () => {
    const db = fakeDb(tables([
      contact('sales', { name: 'Sales Desk', is_primary: true, routing_purposes: ['invoices'] }),
      contact('desk', { name: 'Desk', is_group: true, routing_purposes: [] }),
    ]))
    const draft = await draftOf(db, [ssRow('r1')])
    expect(draft.to).toEqual([])
    expect(draft.noTaggedContacts).toBe(true)
    expect(draft.cc).toEqual([QC, HOUSE_CC])
    expect(draft.greeting).toBe('all')
  })

  it('a lab that is not HQ writes to the contacts it owns', async () => {
    const db = fakeDb(tables())
    const draft = await draftOf(db, [ssRow('r1', { laboratoryId: 'lab-bue' })])
    expect(draft.to).toEqual(['diego@shipper.com.br'])
    expect(draft.greeting).toBe('Diego')
  })

  it('carries the highest next count of the rows and every client of them', async () => {
    const db = fakeDb(tables())
    const draft = await draftOf(db, [
      ssRow('r1', { nextNth: { stuffing: 2, send_ss: 1 } }),
      ssRow('r2', { contractKey: 'c:k2', contractLabel: '43254/26', clientName: 'Dunkin', nextNth: { stuffing: 3, send_ss: 1 } }),
      ssRow('r3', { contractKey: 'c:k3', contractLabel: '43301/26', nextNth: { stuffing: 1, send_ss: 4 } }),
    ])
    expect(draft.nth).toBe(3)
    expect(draft.clientName).toBe('Ahold, Dunkin')
    expect(draft.rowKeys).toEqual(['r1', 'r2', 'r3'])
    expect(draft.subject).toBe('URGENT – 3rd request – Stuffing date / Cooxupe for Ahold, Dunkin / Contract nos. 43163/26, 43254/26, 43301/26')
  })

  it('a send-SS request prints the lab address, empty parts left out', async () => {
    const santos = await draftOf(fakeDb(tables()), [ssRow('r1')], 'send_ss')
    expect(santos.text).toContain('Santos Lab\nRua do Comercio 10\n11010-000 Santos')
    const bue = await draftOf(fakeDb(tables()), [ssRow('r1', { laboratoryId: 'lab-bue' })], 'send_ss')
    expect(bue.text).toContain('Buenaventura Lab\nBuenaventura\n\n')
  })

  describe('the greeting follows the To that goes out', () => {
    const oneTicked = () => fakeDb(tables([
      contact('ana', { name: 'Ana Souza', routing_purposes: ['qc_certificates'] }),
      contact('bruno', { name: 'Bruno Lima', routing_purposes: ['invoices'] }),
    ]))
    const draftTo = (to: string[] | undefined, lang?: 'en' | 'pt') =>
      draftRequest(oneTicked() as any, [ssRow('r1')], 'stuffing', { lang, signatureHtml: null, today: TODAY, to })

    it('the ticked contact alone is greeted by name', async () => {
      const draft = await draftTo(undefined, 'en')
      expect(draft.greeting).toBe('Ana')
      expect(draft.text).toContain('Dear Ana,')
    })

    it('a colleague added by hand: "Dear all,", the prefilled To unchanged', async () => {
      const draft = await draftTo(['ana@shipper.com.br', 'colleague@shipper.com.br'], 'en')
      expect(draft.greeting).toBe('all')
      expect(draft.text).toContain('Dear all,')
      expect(draft.text).not.toContain('Ana')
      expect(draft.to).toEqual(['ana@shipper.com.br'])
    })

    it('the ticked contact replaced by another: the PT "all" greeting, nobody greeted by her name', async () => {
      const draft = await draftTo(['bruno@shipper.com.br'])
      expect(draft.lang).toBe('pt')
      expect(draft.text).toContain('Prezados,')
      expect(draft.text).not.toContain('Prezado(a) Ana')
      expect(draft.html).not.toContain('Ana')
    })

    it('the ticked contact typed in another case keeps the name', async () => {
      const draft = await draftTo([' ANA@Shipper.com.br '], 'en')
      expect(draft.greeting).toBe('Ana')
      expect(draft.text).toContain('Dear Ana,')
    })
  })

  it('writes in the chosen language over the shipper\'s', async () => {
    const draft = await draftRequest(fakeDb(tables()) as any, [ssRow('r1')], 'stuffing', { lang: 'en', signatureHtml: '<p>Anderson</p>', today: TODAY })
    expect(draft.lang).toBe('en')
    expect(draft.text).toContain('Dear all,')
    expect(draft.html).toContain('<p>Anderson</p>')
  })
})

describe('sendRequest', () => {
  const twoRows = () => [
    ssRow('r1', { nextNth: { stuffing: 1, send_ss: 1 } }),
    ssRow('r2', { contractKey: 'c:k2', shipmentId: 'leg-2', pssSampleId: 'p2', contractLabel: '43254/26', nextNth: { stuffing: 2, send_ss: 1 } }),
  ]

  it('uses the highest next count of the rows for the email and each row logs its own nth', async () => {
    const db = fakeDb(tables())
    const rows = twoRows()
    const draft = await draftOf(db, rows)
    expect(draft.nth).toBe(2)
    await sendRequest(db as any, draft, rows, sender)
    expect(inserted(db, 'email_messages')[0].metadata.nth).toBe(2)
    expect(inserted(db, 'ss_requests').map((r) => [r.row_key, r.nth])).toEqual([['r1', 1], ['r2', 2]])
  })

  it('copies head office on a real send', async () => {
    const db = fakeDb(tables())
    const rows = [ssRow('r1')]
    const draft = await draftOf(db, rows)
    const out = await sendRequest(db as any, draft, rows, { ...sender, cc: ['docs@shipper.com.br', 'Wolthers@Wolthers.com'], subject: '  Stuffing date, please  ' })
    expect(out.sandbox).toBe(false)
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(sendMail).toHaveBeenCalledWith({
      mailbox: QC, to: ['ana@shipper.com.br'], cc: ['docs@shipper.com.br', 'Wolthers@Wolthers.com'],
      subject: 'Stuffing date, please', bodyText: draft.text, bodyHtml: draft.html, saveToSentItems: true,
      senderEmail: 'anderson@wolthers.com', senderName: 'Anderson Silva', returnIds: true,
    })
    // Not given at all, it is added.
    await sendRequest(db as any, draft, rows, { ...sender, cc: [] })
    expect(vi.mocked(sendMail).mock.calls[1][0].cc).toEqual([HOUSE_CC])
    expect(vi.mocked(sendMail).mock.calls[1][0].subject).toBe(draft.subject)
    expect(inserted(db, 'email_messages')[1].cc_recipients).toEqual([{ email: HOUSE_CC }])
  })

  it('sandbox: sends to the test recipient, [TEST] subject, logs sandbox true', async () => {
    vi.stubEnv('MICROSOFT_GRAPH_TEST_RECIPIENT', 'tester@wolthers.com')
    const db = fakeDb(tables())
    const rows = [ssRow('r1')]
    const draft = await draftOf(db, rows)
    const out = await sendRequest(db as any, draft, rows, sender)
    expect(out.sandbox).toBe(true)
    const params = vi.mocked(sendMail).mock.calls[0][0]
    expect(params.to).toEqual(['tester@wolthers.com'])
    expect(params.cc).toBeUndefined()
    expect(params.subject).toBe(`[TEST] ${draft.subject}`)
    const message = inserted(db, 'email_messages')[0]
    expect(message.to_recipients).toEqual([{ email: 'tester@wolthers.com' }])
    expect(message.cc_recipients).toEqual([])
    expect(message.metadata.sandbox).toBe(true)
    expect(inserted(db, 'ss_requests')[0]).toMatchObject({
      sandbox: true, to_recipients: ['tester@wolthers.com'], cc_recipients: [], subject: `[TEST] ${draft.subject}`,
    })
  })

  it('logs ss_tracker metadata with the batch id and row keys', async () => {
    const db = fakeDb(tables())
    const rows = twoRows()
    const draft = await draftOf(db, rows)
    const out = await sendRequest(db as any, draft, rows, sender)
    expect(out.batchId).toMatch(UUID)
    const [message] = inserted(db, 'email_messages')
    expect(message).toMatchObject({
      direction: 'outbound', status: 'sent', mailbox: QC, from_email: QC, sender_email: 'anderson@wolthers.com',
      to_recipients: [{ email: 'ana@shipper.com.br' }], cc_recipients: [{ email: QC }, { email: HOUSE_CC }],
      subject: draft.subject, body_text: draft.text, body_html: draft.html,
      // Two contracts: no one contract; one client; the shipper is the seller of the message.
      contract_id: null, buyer_id: 'cl1', seller_id: 'sh1', sent_by: 'user-1',
    })
    expect(message.metadata).toEqual({
      source: 'ss_tracker', kind: 'stuffing', batch_id: out.batchId, row_keys: ['r1', 'r2'], sample_ids: ['p1', 'p2'],
      nth: 2, sandbox: false, company_id: 'sh1',
    })
    const requests = inserted(db, 'ss_requests')
    expect(requests).toHaveLength(2)
    expect(requests[1]).toMatchObject({
      row_key: 'r2', contract_key: 'c:k2', shipment_id: 'leg-2', pss_sample_id: 'p2', kind: 'stuffing', nth: 2,
      batch_id: out.batchId, email_message_id: message.id, to_recipients: ['ana@shipper.com.br'],
      cc_recipients: [QC, HOUSE_CC], subject: draft.subject, lang: 'pt', sandbox: false, sent_by: 'user-1',
      graph_conversation_id: null, internet_message_id: null,
    })
    expect(requests[0].sent_at).toBe(message.sent_at)
  })

  it('stores the conversation id when Graph returns ids', async () => {
    vi.mocked(sendMail).mockResolvedValue({ graphMessageId: 'g-1', internetMessageId: '<m-1@wolthers.com>', conversationId: 'conv-1' })
    const db = fakeDb(tables())
    const rows = [ssRow('r1')]
    await sendRequest(db as any, await draftOf(db, rows), rows, sender)
    expect(inserted(db, 'ss_requests')[0]).toMatchObject({ graph_conversation_id: 'conv-1', internet_message_id: '<m-1@wolthers.com>' })
    // One contract: the message files under it.
    expect(inserted(db, 'email_messages')[0].contract_id).toBe('k1')
  })

  it('two legs of one contract: one row each in ss_requests, their PSS named once', async () => {
    const db = fakeDb(tables())
    const rows = [ssRow('c:k1|leg-1'), ssRow('c:k1|leg-2', { shipmentId: 'leg-2', legIndex: 2, legCount: 2 })]
    await sendRequest(db as any, await draftOf(db, rows), rows, sender)
    expect(inserted(db, 'email_messages')[0]).toMatchObject({ contract_id: 'k1', metadata: { sample_ids: ['p1'], row_keys: ['c:k1|leg-1', 'c:k1|leg-2'] } })
    expect(inserted(db, 'ss_requests').map((r) => [r.row_key, r.shipment_id])).toEqual([['c:k1|leg-1', 'leg-1'], ['c:k1|leg-2', 'leg-2']])
  })

  it('logs nothing when Graph fails', async () => {
    vi.mocked(sendMail).mockRejectedValue(new Error('Graph send: 403 ErrorAccessDenied'))
    const db = fakeDb(tables())
    const rows = [ssRow('r1')]
    const draft = await draftOf(db, rows)
    await expect(sendRequest(db as any, draft, rows, sender)).rejects.toThrow('Graph send: 403 ErrorAccessDenied')
    expect(db.inserts).toEqual([])
  })

  it('a log that fails after the send is reported, not thrown, and the other log is still written', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const db = fakeDb(tables(), { failInsert: (t) => t === 'email_messages' })
    const rows = [ssRow('r1')]
    const out = await sendRequest(db as any, await draftOf(db, rows), rows, sender)
    expect(out.logError).toBe('Sent, but the email log could not be saved')
    expect(inserted(db, 'ss_requests')).toEqual([expect.objectContaining({ row_key: 'r1', email_message_id: null })])
    expect(logged).toHaveBeenCalled()

    const db2 = fakeDb(tables(), { failInsert: (t) => t === 'ss_requests' })
    const out2 = await sendRequest(db2 as any, await draftOf(db2, rows), rows, sender)
    expect(out2.logError).toBe('Sent, but the request count could not be saved')
    expect(inserted(db2, 'email_messages')).toHaveLength(1)
    logged.mockRestore()
  })
})
