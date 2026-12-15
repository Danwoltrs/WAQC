import { describe, it, expect, vi } from 'vitest'
import type { RawCertSampleRow } from '@/lib/report-data'
import { shareKey } from '@/lib/approval-notification/send-queue'
import {
  rolesOn,
  sharedPairsNeeded,
  visibleToSubject,
  resolveSubject,
  toSubjectRow,
  ownShipperRows,
  narrowToSubject,
  type SubjectCompanyRow,
} from './report-subject'

let n = 0
function cert(o: {
  client?: string | null
  importer?: string | null
  roaster?: string | null
  lab?: string | null
  deleted?: boolean
}): RawCertSampleRow {
  n++
  return {
    certificate_number: `C-${n}`,
    created_at: '2026-01-01',
    is_rejected: false,
    compliance_violations: null,
    sample: {
      id: `s${n}`,
      sample_type: null,
      client_id: o.client ?? null,
      importer_id: o.importer ?? null,
      roaster_id: o.roaster ?? null,
      laboratory_id: o.lab ?? null,
      deleted_at: o.deleted ? '2026-02-01' : null,
      origin: null,
      micro_origin: null,
      container_nr: null,
      ico_number: null,
      bag_count: null,
      bag_weight_kg: null,
      equivalent_60kg_bags: null,
      bags_quantity_mt: null,
      buyer_contract_nr: null,
      exporter: null,
      seller: null,
      importer: null,
      roaster: null,
    },
  }
}

const company = (o: Partial<SubjectCompanyRow> = {}): SubjectCompanyRow => ({
  id: 'X',
  name: 'Legal X',
  fantasy_name: 'Fancy X',
  logo_url: null,
  company_types: null,
  trading_roles: null,
  is_qc_client: false,
  ...o,
})

function fakeDb(result: { data: unknown; error: unknown }) {
  const q: any = { select: () => q, in: () => q, eq: () => Promise.resolve(result) }
  return { from: vi.fn(() => q) } as any
}

describe('rolesOn', () => {
  it('returns client and importer when both match', () => {
    expect([...rolesOn(cert({ client: 'X', importer: 'X' }), 'X')].sort()).toEqual(['client', 'importer'])
  })
})

describe('visibleToSubject', () => {
  it('hides a roaster-only certificate unless the pair is shared', () => {
    const c = cert({ client: 'C', roaster: 'X', lab: 'L' })
    expect(visibleToSubject(c, 'X', new Set())).toBe(false)
    expect(visibleToSubject(c, 'X', new Set([shareKey('C', 'L')]))).toBe(true)
  })
  it('always shows importer and client', () => {
    expect(visibleToSubject(cert({ client: 'C', importer: 'X', lab: 'L' }), 'X', new Set())).toBe(true)
    expect(visibleToSubject(cert({ client: 'X', lab: 'L' }), 'X', new Set())).toBe(true)
  })
})

describe('sharedPairsNeeded', () => {
  it('lists roaster-only certificates and skips null lab or client', () => {
    const certs = [
      cert({ client: 'C', roaster: 'X', lab: 'L' }),
      cert({ client: 'C', roaster: 'X', lab: null }),
      cert({ client: null, roaster: 'X', lab: 'L' }),
      cert({ client: 'C', importer: 'X', roaster: 'X', lab: 'L2' }),
    ]
    expect(sharedPairsNeeded(certs, 'X')).toEqual([{ company_id: 'C', laboratory_id: 'L' }])
  })
})

describe('resolveSubject', () => {
  it('keeps QC client behaviour', () => {
    const s = resolveSubject(company({ is_qc_client: true, company_types: ['roaster'] }), [])
    expect(s).toMatchObject({ role: 'client', isParty: false, isRoaster: true, sankeyType: 'roaster', display: 'Fancy X' })
  })
  it('picks the majority role for a party; ties and empty go to importer', () => {
    const r = () => cert({ client: 'C', roaster: 'X' })
    const i = () => cert({ client: 'C', importer: 'X' })
    expect(resolveSubject(company(), [r(), r(), r(), i()]).sankeyType).toBe('party_roaster')
    expect(resolveSubject(company(), [r(), r(), i(), i()]).sankeyType).toBe('party_importer')
    const empty = resolveSubject(company(), [])
    expect(empty).toMatchObject({ sankeyType: 'party_importer', role: 'importer', isParty: true, isRoaster: false })
  })
})

describe('resolveSubject — non-QC client majority', () => {
  it('resolves as a client subject when client certificates outnumber importer and roaster ones', () => {
    const c = () => cert({ client: 'X' })
    const i = () => cert({ client: 'C', importer: 'X' })
    const s = resolveSubject(company({ is_qc_client: false, company_types: ['roaster'] }), [c(), c(), i()])
    expect(s).toMatchObject({ role: 'client', isParty: false, isRoaster: true, sankeyType: 'roaster' })
  })
  it('stays a party when client does not strictly lead', () => {
    const c = () => cert({ client: 'X' })
    const i = () => cert({ client: 'C', importer: 'X' })
    expect(resolveSubject(company({ is_qc_client: false }), [c(), i()])).toMatchObject({ role: 'importer', isParty: true })
  })
})

describe('toSubjectRow / ownShipperRows', () => {
  const base = () => ({
    approval_date: '2026-01-05', certificate_number: 'X-1/26', exporter_name: 'Grano', seller_name: 'Volcafe',
    importer_name: null, client_name: null, importer_contract_nr: null, roaster_name: null,
    container_nr: null, ico_marks: null, bags: 1, mt: 1, is_rejected: false,
  })
  it('keeps the shipper on the subject\'s own certificates', () => {
    const r = toSubjectRow(base(), cert({ client: 'X' }), 'X')
    expect(r).toMatchObject({ as_client: true, exporter_name: 'Grano' })
  })
  it('masks the shipper to the seller where the subject is not the client', () => {
    const r = toSubjectRow(base(), cert({ client: 'C', importer: 'X' }), 'X')
    expect(r).toMatchObject({ as_client: false, exporter_name: 'Volcafe' })
  })
  it('ownShipperRows drops only as_client:false rows', () => {
    const rows = [{ as_client: true }, { as_client: false }, {}]
    expect(ownShipperRows(rows)).toHaveLength(2)
  })
})

describe('narrowToSubject', () => {
  it('fails closed when the settings read errors', async () => {
    const db = fakeDb({ data: null, error: { message: 'boom' } })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = await narrowToSubject(db, company(), [cert({ client: 'C', roaster: 'X', lab: 'L' })])
    spy.mockRestore()
    expect(out.certs).toHaveLength(0)
  })
  it('lists a client+roaster certificate once, and drops deleted and unrelated rows', async () => {
    const db = fakeDb({ data: [], error: null })
    const out = await narrowToSubject(db, company(), [
      cert({ client: 'X', roaster: 'X', lab: 'L' }),
      cert({ client: 'X', deleted: true }),
      cert({ client: 'Z' }),
    ])
    expect(out.certs).toHaveLength(1)
    expect(db.from).not.toHaveBeenCalled()
  })
})
