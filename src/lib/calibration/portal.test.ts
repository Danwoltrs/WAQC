import { describe, expect, it } from 'vitest'
import { builtinForm } from './forms'
import { portalCalibrations, portalSession } from './portal'

const CO = '11111111-1111-4111-8111-111111111111'
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

type Row = Record<string, any>
function fake(t: Record<string, Row[]>): any {
  return {
    from(table: string) {
      let rows = [...(t[table] ?? [])]
      const chain: any = {
        select() { return chain },
        eq(c: string, v: any) { rows = rows.filter((r) => r[c] === v); return chain },
        in(c: string, v: any[]) { rows = rows.filter((r) => v.includes(r[c])); return chain },
        is(c: string, v: any) { rows = rows.filter((r) => (r[c] ?? null) === v); return chain },
        order(c: string, o: { ascending: boolean }) { rows.sort((a, b) => (a[c] < b[c] ? -1 : 1) * (o.ascending ? 1 : -1)); return chain },
        maybeSingle() { return Promise.resolve({ data: rows[0] ?? null, error: null }) },
        then(res: any) { return Promise.resolve({ data: rows, error: null }).then(res) },
      }
      return chain
    },
  }
}

const s = (id: string, status: string, extra: Row = {}) => ({
  id, title: `T ${id[0]}`, session_date: '2026-12-19', location: 'Farm', default_locale: 'en', status, deleted_at: null, form: builtinForm('sca-standard'), ...extra,
})

function world(): any {
  return fake({
    calibration_sessions: [
      s(A, 'revealed'), s(B, 'draft'), s(C, 'closed', { deleted_at: '2026-12-20', session_date: '2026-12-21' }),
      s(D, 'closed', { session_date: '2026-12-01' }),
    ],
    calibration_session_companies: [
      { session_id: A, company_id: CO }, { session_id: B, company_id: CO },
      { session_id: C, company_id: CO }, { session_id: D, company_id: 'OTHER' },
    ],
    calibration_samples: [{ session_id: A }, { session_id: A }],
    calibration_participants: [
      { session_id: A, removed_at: null }, { session_id: A, removed_at: '2026-12-19' }, { session_id: A, removed_at: null },
    ],
  })
}

describe('portalCalibrations', () => {
  it('lists only revealed or closed, live sessions the company took part in', async () => {
    const rows = await portalCalibrations(world(), CO)
    expect(rows.map((r) => r.id)).toEqual([A])
    expect(rows[0]).toEqual({ id: A, title: `T a`, session_date: '2026-12-19', location: 'Farm', lots: 2, cuppers: 2, default_locale: 'en' })
  })
  it('lists nothing for a company with no rows', async () => {
    expect(await portalCalibrations(world(), 'NONE')).toEqual([])
  })
})

describe('portalSession', () => {
  it('returns a revealed session of the company, and null otherwise', async () => {
    expect((await portalSession(world(), CO, A))?.id).toBe(A)
    expect(await portalSession(world(), CO, B)).toBeNull()
    expect(await portalSession(world(), CO, C)).toBeNull()
    expect(await portalSession(world(), CO, D)).toBeNull()
  })
})
