import { describe, it, expect } from 'vitest'
import {
  buildReportCompanyRows,
  companyIdsOf,
  fetchReportCompanyRows,
  monthsBack,
  roasterSharePairs,
  type CertRoleRow,
  type CompanyNameRow,
} from './report-company-fallback'
import { shareKey } from '@/lib/approval-notification/send-queue'

const NOW = new Date('2026-12-16T12:00:00Z')

let seq = 0
function cert(
  opts: { client?: string; importer?: string; roaster?: string; lab?: string; at?: string; deleted?: boolean },
): CertRoleRow {
  return {
    id: `cert-${++seq}`,
    created_at: opts.at ?? '2026-12-01T10:00:00Z',
    sample: {
      deleted_at: opts.deleted ? '2026-12-02T00:00:00Z' : null,
      client_id: opts.client ?? null,
      importer_id: opts.importer ?? null,
      roaster_id: opts.roaster ?? null,
      laboratory_id: opts.lab ?? 'lab-santos',
    },
  }
}

const co = (id: string, name: string, extra: Partial<CompanyNameRow> = {}): CompanyNameRow => ({
  id, name, fantasy_name: null, is_qc_client: false, ...extra,
})

const COMPANIES = [
  co('dunkin', 'Dunkin Brands', { fantasy_name: " Dunkin' ", is_qc_client: true }),
  co('blaser', 'Blaser', { is_qc_client: true }),
  co('ofi', 'OFI'),
  co('mp', 'Mother Parkers'),
  co('qusac', 'Qusac'),
  co('waqc', 'Wolthers QC', { fantasy_name: 'W&A QC', is_qc_client: true }),
]

const byId = (rows: ReturnType<typeof buildReportCompanyRows>) => new Map(rows.map((r) => [r.company_id, r]))

describe('buildReportCompanyRows', () => {
  it('lists an importer that is never a QC client, with its role and counts', () => {
    const rows = byId(buildReportCompanyRows(
      [cert({ client: 'dunkin', importer: 'ofi' }), cert({ client: 'blaser', importer: 'ofi' })],
      new Set(), COMPANIES, NOW,
    ))
    expect(rows.get('ofi')).toMatchObject({
      display_name: 'OFI', is_qc_client: false,
      has_client_role: false, has_importer_role: true, has_roaster_role: false,
      certs_3m: 2, certs_6m: 2, certs_12m: 2,
    })
  })

  it('counts a certificate once when the company holds two roles on it', () => {
    const rows = byId(buildReportCompanyRows([cert({ client: 'blaser', importer: 'blaser' })], new Set(), COMPANIES, NOW))
    expect(rows.get('blaser')).toMatchObject({ has_client_role: true, has_importer_role: true, certs_12m: 1 })
  })

  it('leaves out a roaster-only certificate when the client does not share with all parties', () => {
    const rows = byId(buildReportCompanyRows([cert({ client: 'dunkin', roaster: 'mp' })], new Set(), COMPANIES, NOW))
    expect(rows.has('mp')).toBe(false)
    expect(rows.get('dunkin')?.certs_12m).toBe(1)
  })

  it('keeps a roaster-only certificate when the client shares with all parties for that lab', () => {
    const shared = new Set([shareKey('dunkin', 'lab-santos')])
    const rows = byId(buildReportCompanyRows(
      [cert({ client: 'dunkin', roaster: 'mp' }), cert({ client: 'dunkin', roaster: 'mp', lab: 'lab-varginha' })],
      shared, COMPANIES, NOW,
    ))
    expect(rows.get('mp')).toMatchObject({ has_roaster_role: true, certs_12m: 1 })
  })

  it('keeps the roaster when it is also the importer, whatever the sharing setting', () => {
    const rows = byId(buildReportCompanyRows([cert({ client: 'dunkin', importer: 'qusac', roaster: 'qusac' })], new Set(), COMPANIES, NOW))
    expect(rows.get('qusac')).toMatchObject({ has_importer_role: true, has_roaster_role: true, certs_12m: 1 })
  })

  it('splits counts into the 3, 6 and 12 month windows and keeps companies with only old certificates', () => {
    const rows = byId(buildReportCompanyRows(
      [
        cert({ client: 'blaser', at: '2026-11-20T00:00:00Z' }), // inside 3 months
        cert({ client: 'blaser', at: '2026-08-01T00:00:00Z' }), // inside 6
        cert({ client: 'blaser', at: '2026-01-10T00:00:00Z' }), // inside 12
        cert({ client: 'blaser', at: '2025-06-01T00:00:00Z' }), // older
        cert({ client: 'ofi', at: '2024-03-01T00:00:00Z' }),
      ],
      new Set(), COMPANIES, NOW,
    ))
    expect(rows.get('blaser')).toMatchObject({ certs_3m: 1, certs_6m: 2, certs_12m: 3 })
    expect(rows.get('ofi')).toMatchObject({ certs_3m: 0, certs_6m: 0, certs_12m: 0 })
  })

  it('skips soft-deleted samples, our own record and ids with no readable company', () => {
    const rows = byId(buildReportCompanyRows(
      [cert({ client: 'blaser', deleted: true }), cert({ client: 'waqc' }), cert({ client: 'ghost' })],
      new Set(), COMPANIES, NOW,
    ))
    expect([...rows.keys()]).toEqual([])
  })

  it('names a company by its trimmed fantasy name and sorts busiest first, then by name', () => {
    const rows = buildReportCompanyRows(
      [
        cert({ client: 'dunkin' }), cert({ client: 'dunkin' }),
        cert({ client: 'blaser' }),
        cert({ client: 'dunkin', importer: 'ofi' }),
      ],
      new Set(), COMPANIES, NOW,
    )
    expect(rows.map((r) => r.display_name)).toEqual(["Dunkin'", 'Blaser', 'OFI'])
  })
})

describe('roasterSharePairs / companyIdsOf', () => {
  it('asks only about roasters that are neither client nor importer', () => {
    const certs = [
      cert({ client: 'dunkin', roaster: 'mp' }),
      cert({ client: 'dunkin', roaster: 'mp' }),
      cert({ client: 'dunkin', importer: 'qusac', roaster: 'qusac' }),
      cert({ client: 'blaser', roaster: 'qusac', deleted: true }),
    ]
    expect(roasterSharePairs(certs)).toEqual([{ company_id: 'dunkin', laboratory_id: 'lab-santos' }])
    expect(companyIdsOf(certs).sort()).toEqual(['dunkin', 'mp', 'qusac'])
  })
})

describe('monthsBack', () => {
  it('clamps to the last day of a shorter month, as Postgres does', () => {
    expect(new Date(monthsBack(new Date('2026-05-31T08:00:00Z'), 3)).toISOString()).toBe('2026-02-28T08:00:00.000Z')
    expect(new Date(monthsBack(NOW, 12)).toISOString()).toBe('2025-12-16T12:00:00.000Z')
  })
})

describe('fetchReportCompanyRows', () => {
  /** Minimal Supabase stand-in: serves certificates in pages, sharing settings and companies by id. */
  function fakeDb(tables: { certificates: CertRoleRow[]; settings: Array<{ company_id: string; laboratory_id: string }>; companies: CompanyNameRow[] }) {
    const calls: Array<{ table: string; range?: [number, number]; inIds?: string[] }> = []
    const from = (table: string) => {
      const call: (typeof calls)[number] = { table }
      calls.push(call)
      const q: any = {
        select: () => q, order: () => q, eq: () => q,
        in: (col: string, ids: string[]) => { if (col === 'id') call.inIds = ids; return q },
        range: (a: number, b: number) => { call.range = [a, b]; return q },
        then: (resolve: (v: unknown) => void) => {
          if (table === 'certificates') {
            const [a, b] = call.range ?? [0, tables.certificates.length - 1]
            return resolve({ data: tables.certificates.slice(a, b + 1), error: null })
          }
          if (table === 'qc_client_settings') return resolve({ data: tables.settings, error: null })
          return resolve({ data: tables.companies.filter((c) => call.inIds?.includes(c.id)), error: null })
        },
      }
      return q
    }
    return { db: { from } as any, calls }
  }

  it('reads every certificate page, applies sharing, and names the companies', async () => {
    const certificates = [
      ...Array.from({ length: 1000 }, () => cert({ client: 'dunkin', roaster: 'mp' })),
      cert({ client: 'dunkin', importer: 'ofi' }),
      cert({ client: 'blaser', roaster: 'qusac' }),
    ]
    const { db, calls } = fakeDb({
      certificates,
      settings: [{ company_id: 'dunkin', laboratory_id: 'lab-santos' }],
      companies: COMPANIES,
    })
    const rows = byId(await fetchReportCompanyRows(db, NOW))
    expect(calls.filter((c) => c.table === 'certificates')).toHaveLength(2)
    expect(rows.get('dunkin')?.certs_12m).toBe(1001)
    expect(rows.get('mp')).toMatchObject({ has_roaster_role: true, certs_12m: 1000 })
    expect(rows.get('ofi')).toMatchObject({ has_importer_role: true, certs_12m: 1 })
    expect(rows.has('qusac')).toBe(false) // Blaser does not share with all parties
  })
})
