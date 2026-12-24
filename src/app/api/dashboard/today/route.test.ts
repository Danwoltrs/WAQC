import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb } from '@/lib/dashboard/test-db'

const h = vi.hoisted(() => ({ user: { id: 'u' } as { id: string } | null, db: null as any, admin: null as any, sendQueue: vi.fn() }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ ...h.db, auth: { getUser: async () => ({ data: { user: h.user }, error: null }) } }) }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => h.admin }))
vi.mock('@/lib/approval-notification/send-queue', () => ({ loadSendQueue: h.sendQueue }))

import { GET } from './route'

const sample = (id: string, over: Record<string, unknown> = {}) => ({
  id, tracking_number: `SAN-${id}/26`, lab_source_sample_id: null, laboratory_id: 'santos', deleted_at: null, sample_type: 'pss',
  status: 'in_progress', workflow_stage: 'analysis', created_at: '2026-12-17T12:00:00Z', exporter_sample_number: `S-${id}`,
  container_nr: null, ico_number: null, offer_number: null, wolthers_contract_nr: null, buyer_contract_nr: null, tin_label_printed_at: null,
  client_id: 'ahold', client: { name: 'AHOLD BV', fantasy_name: 'Ahold' }, seller: { name: 'EISA LTDA', fantasy_name: 'Eisa' }, exporter: null,
  quality_name: 'NY 2/3', quality_spec: null, equivalent_60kg_bags: 320, ...over,
})
const decided = { status: 'approved', workflow_stage: 'certified' }

let tables: Record<string, any[]>
function setup(profile: Record<string, unknown>, opts: { failing?: string[]; adminFailing?: string[] } = {}) {
  const certificates = (tables.certificates ?? []).map((c, i) => ({
    id: `cert-${i}`, status: 'issued', voided_at: null, standby_at: null, finalized_at: null, is_rejected: false, compliance_violations: null, override_comment: null,
    certificate_number: `SAK-${i}/26`, created_at: '2026-12-21T12:00:00Z', ...c, sample: tables.samples.find((s) => s.id === c.sample_id),
  }))
  const all = {
    ...tables, certificates, profiles: [{ id: 'u', is_global_admin: false, ...profile }],
    laboratories: [
      { id: 'santos', name: 'W', city: 'Santos', country: 'Brazil', type: 'hq', pre_cert_check: false },
      { id: 'bun', name: 'W', city: 'Buenaventura', country: 'Colombia', type: 'lab', pre_cert_check: true },
    ],
  }
  h.db = fakeDb(all, { failing: opts.failing })
  h.admin = fakeDb(all, { failing: opts.adminFailing })
}
const get = async (query = '') => {
  const res = await GET(new Request(`http://x/api/dashboard/today${query}`) as any)
  return { status: res.status, body: await res.json() }
}
const santosStaff = { laboratory_id: 'santos', qc_role: 'lab_personnel' }
const bunStaff = { laboratory_id: 'bun', qc_role: 'lab_quality_manager' }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T15:00:00Z') })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost')
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'k')
  h.user = { id: 'u' }
  h.sendQueue.mockReset().mockResolvedValue({ status: 200, body: { clients: [], unsent: [{ sampleId: 'x', issuedAt: '2026-12-18T12:00:00Z' }, { sampleId: 'y', issuedAt: '2026-12-16T12:00:00Z' }] } })
  tables = {
    samples: [
      sample('cup'), sample('old', { created_at: '2026-12-11T12:00:00Z', workflow_stage: 'received', status: 'received' }),
      sample('grade', { workflow_stage: 'review', status: 'under_review', created_at: '2026-12-18T12:00:00Z' }),
      sample('sibling', { lab_source_sample_id: 'cup' }), sample('gone', { deleted_at: 'x' }),
      sample('done', decided), sample('rej', { status: 'rejected', workflow_stage: 'rejected', wolthers_contract_nr: '43219/26' }),
      sample('bcup', { laboratory_id: 'bun' }), sample('bdone', { laboratory_id: 'bun', ...decided }),
      sample('brej', { laboratory_id: 'bun', status: 'rejected', workflow_stage: 'rejected', wolthers_contract_nr: '50001/26' }),
    ],
    certificates: [
      { sample_id: 'done' }, { sample_id: 'rej', is_rejected: true, compliance_violations: ['Quakers: 12 exceeds maximum (8)'], created_at: '2026-12-15T12:00:00Z' },
      { sample_id: 'bdone' }, { sample_id: 'brej', is_rejected: true, created_at: '2026-12-15T12:00:00Z' },
    ],
    cupping_sessions: [
      { id: 's1', status: 'active', sample_ids: ['cup', 'bcup'], cupper_ids: ['c1', 'c2'] },
      { id: 's2', status: 'setup', sample_ids: ['cup'], cupper_ids: ['c2', 'c3'] },
      { id: 's3', status: 'completed', sample_ids: ['cup'], cupper_ids: ['c9'] },
    ],
    cupping_scores: [{ id: '1', sample_id: 'cup', cupper_id: 'c1' }, { id: '2', sample_id: 'cup', cupper_id: 'c1' }, { id: '3', sample_id: 'cup', cupper_id: 'visitor' }],
    qc_sys_sync_issues: [{ id: 'i1', sample_id: 'cup', resolved_at: null }, { id: 'i2', sample_id: 'bcup', resolved_at: null }, { id: 'i3', sample_id: 'done', resolved_at: 'x' }],
  }
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('GET /api/dashboard/today', () => {
  it('401 signed out; 403 for a client login, with no sample read', async () => {
    setup({ laboratory_id: 'santos', qc_role: 'client' })
    expect((await get()).status).toBe(403)
    expect(h.db.queries.some((q: any) => q.table === 'samples')).toBe(false)
    h.user = null
    expect((await get()).status).toBe(401)
  })

  it('gives Santos its own day', async () => {
    setup(santosStaff)
    const { status, body } = await get()
    expect(status).toBe(200)
    expect(body).toMatchObject({ lab: { id: 'santos', city: 'Santos' }, date: '2026-12-21', readOnly: false, canSeeAllLabs: true })
    expect(body.open.data.map((r: any) => [r.id, r.label, r.stage, r.nextStep, r.waitingDays])).toEqual([
      ['old', 'SMP S-old', 'assign', 'Assign cuppers', 6],
      ['cup', 'SMP S-cup', 'cup', 'Cupping, 1 of 3 done', 2],
      ['grade', 'SMP S-grade', 'grade', 'Finish grading', 1],
    ])
    expect(body.decidedToday.data).toEqual([expect.objectContaining({ lotId: 'done', label: 'SAK-0/26', client: 'Ahold', rejected: false, reason: null })])
    expect(body.toSend.data.waitingDays).toEqual([3, 1])
    expect(body.tins.data).toBe(1)
    expect(body.syncIssues.data).toBe(1)
    expect(body.rejectedPss.data).toEqual([{ certificateSampleId: 'rej', label: 'SAK-1/26', client: 'Ahold', days: 4 }])
    expect(body.standby).toBeNull()
    expect(body.weeks.data.weeks).toHaveLength(12)
    expect(body.weeks.data.outcome).toMatchObject({ decided: 2, rejected: 1, approvalRate: 50 })
  })

  it('Buenaventura staff asking for Santos get only Buenaventura rows in every block', async () => {
    setup(bunStaff)
    const { body } = await get('?lab=santos')
    expect(body).toMatchObject({ lab: { id: 'bun' }, readOnly: false, canSeeAllLabs: false })
    expect(body.open.data.map((r: any) => r.id)).toEqual(['bcup'])
    expect(body.decidedToday.data.map((r: any) => r.lotId)).toEqual(['bdone'])
    expect(body.rejectedPss.data.map((r: any) => r.certificateSampleId)).toEqual(['brej'])
    expect(body.syncIssues.data).toBe(1)
    expect(body.tins.data).toBe(1)
    expect(body.weeks.data.outcome.decided).toBe(2)
    expect(h.sendQueue.mock.calls[0][1].scope).toEqual({ ownLabId: 'bun', isGlobal: false, isHq: false })
  })

  it('Santos staff looking at Buenaventura get it to view only, with its standby count', async () => {
    tables.samples.push(sample('sb', { laboratory_id: 'bun', ...decided }))
    tables.certificates.push({ sample_id: 'sb', status: 'draft', standby_at: '2026-12-20T12:00:00Z', created_at: '2026-12-20T12:00:00Z' })
    setup(santosStaff)
    const { body } = await get('?lab=bun')
    expect(body).toMatchObject({ lab: { id: 'bun', city: 'Buenaventura' }, readOnly: true, canSeeAllLabs: true, standby: { ok: true, data: 1 } })
    expect(body.open.data.map((r: any) => r.id)).toEqual(['bcup'])
    expect(h.sendQueue.mock.calls[0][1].scope.ownLabId).toBe('bun')
  })

  it('the last 7 and 30 days count their own lots, each beside the days before', async () => {
    const at = (id: string, created_at: string, rejected = false) => {
      tables.samples.push(sample(id, { created_at: '2026-10-20T12:00:00Z', ...(rejected ? { status: 'rejected', workflow_stage: 'rejected' } : decided) }))
      tables.certificates.push({ sample_id: id, created_at, is_rejected: rejected })
    }
    tables.samples = []
    tables.certificates = []
    at('today', '2026-12-21T12:00:00Z')
    at('first7', '2026-12-15T03:30:00Z', true) // 00:30 in Santos: the first of the 7 days
    at('late14', '2026-12-15T02:30:00Z') // 23:30 on the 14th in Santos
    at('first30', '2026-11-22T12:00:00Z')
    at('before30', '2026-11-21T12:00:00Z')
    setup(santosStaff)
    const { decided: rows, week, month } = (await get()).body.recent.data
    expect(rows.map((r: any) => [r.lotId, r.day])).toEqual([['today', '2026-12-21'], ['first7', '2026-12-15'], ['late14', '2026-12-14'], ['first30', '2026-11-22']])
    expect(week.days).toHaveLength(7)
    expect(week.days[0]).toEqual({ week: '2026-12-15', approved: 0, rejected: 1 })
    expect(week.now).toMatchObject({ decided: 2, rejected: 1 })
    expect(week.before.decided).toBe(1)
    expect(month.days).toHaveLength(30)
    expect(month.now.decided).toBe(4)
    expect(month.before.decided).toBe(1)
  })

  it('returns all of 1,200 open lots', async () => {
    tables.samples = Array.from({ length: 1200 }, (_, i) => sample(`l${i}`, { workflow_stage: 'received' }))
    tables.certificates = []
    setup(santosStaff)
    expect((await get()).body.open.data).toHaveLength(1200)
  })

  it('a lot decided in October whose new contract is certified today is not decided today', async () => {
    tables.samples = [sample('a', decided), sample('b', { lab_source_sample_id: 'a', ...decided })]
    tables.certificates = [{ sample_id: 'a', created_at: '2026-10-07T12:00:00Z' }, { sample_id: 'b' }]
    setup(santosStaff)
    const { body } = await get()
    expect(body.decidedToday.data).toEqual([])
    expect(body.weeks.data.outcome.decided).toBe(1)
  })

  it('a later PSS on the same contract takes the rejected one off the list', async () => {
    tables.samples.push(sample('new', { wolthers_contract_nr: '43219/26', created_at: '2026-12-19T12:00:00Z' }))
    setup(santosStaff)
    expect((await get()).body.rejectedPss.data).toEqual([])
  })

  it('one failing read turns only its own block to ok:false', async () => {
    setup(santosStaff, { adminFailing: ['cupping_sessions'] })
    const { status, body } = await get()
    expect(status).toBe(200)
    expect(body.open).toEqual({ ok: false })
    expect(body.decidedToday.ok && body.toSend.ok && body.tins.ok && body.syncIssues.ok && body.weeks.ok).toBe(true)
  })

  it('sync issues count lots: contracts of one lot once, deleted samples never', async () => {
    tables.qc_sys_sync_issues.push({ id: 'i4', sample_id: 'sibling', resolved_at: null }, { id: 'i5', sample_id: 'gone', resolved_at: null }, { id: 'i6', sample_id: 'grade', resolved_at: null })
    setup(santosStaff)
    expect((await get()).body.syncIssues.data).toBe(2)
  })

  it('a send queue error is an error, never an empty queue', async () => {
    h.sendQueue.mockResolvedValue({ status: 500, body: { error: 'no' } })
    setup(santosStaff)
    expect((await get()).body.toSend).toEqual({ ok: false })
  })

  it('never carries the internal number', async () => {
    tables.certificates[0].certificate_number = 'SAN-done/26'
    setup(santosStaff)
    expect(JSON.stringify((await get()).body)).not.toContain('SAN-')
  })
})
