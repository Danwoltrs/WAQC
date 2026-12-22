import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb } from '@/lib/dashboard/test-db'

const h = vi.hoisted(() => ({ user: { id: 'u' } as { id: string } | null, db: null as any }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ ...h.db, auth: { getUser: async () => ({ data: { user: h.user }, error: null }) } }) }))

import { GET } from './route'

const laboratories = [
  { id: 'santos', name: 'W', city: 'Santos', country: 'Brazil', type: 'hq', is_active: true, pre_cert_check: false },
  { id: 'bun', name: 'W', city: 'Buenaventura', country: 'Colombia', type: 'lab', is_active: true, pre_cert_check: true },
]
const setup = (profile: Record<string, unknown>, failing: string[] = []) => {
  h.db = fakeDb({ laboratories, profiles: [{ id: 'u', is_global_admin: false, ...profile }], samples: [], certificates: [] }, { failing })
}
const get = async (query = '') => {
  const res = await GET(new Request(`http://x/api/dashboard/all-labs${query}`) as any)
  return { status: res.status, body: await res.json() }
}

beforeEach(() => {
  h.user = { id: 'u' }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('GET /api/dashboard/all-labs', () => {
  it('401 signed out', async () => {
    setup({ laboratory_id: 'santos', qc_role: 'lab_personnel' })
    h.user = null
    expect((await get()).status).toBe(401)
  })

  it.each([
    ['Buenaventura staff', { laboratory_id: 'bun', qc_role: 'lab_quality_manager' }],
    ['a global admin in Buenaventura', { laboratory_id: 'bun', qc_role: 'global_admin', is_global_admin: true }],
    ['a global admin with no laboratory', { laboratory_id: null, qc_role: 'global_admin', is_global_admin: true }],
    ['a client login bound to Santos', { laboratory_id: 'santos', qc_role: 'client' }],
  ])('403 for %s, and no lot is read', async (_name, profile) => {
    setup(profile)
    expect((await get()).status).toBe(403)
    expect(h.db.queries.some((q: any) => ['certificates', 'samples'].includes(q.table))).toBe(false)
  })

  it('answers Santos staff; an unknown period is 12 weeks', async () => {
    setup({ laboratory_id: 'santos', qc_role: 'lab_personnel' })
    expect(await get('?period=4w')).toMatchObject({ status: 200, body: { period: '4w' } })
    expect((await get('?period=forever')).body.period).toBe('12w')
    expect((await get()).body.weeks).toHaveLength(12)
  })

  it('a failed read is an error, not an empty network', async () => {
    setup({ laboratory_id: 'santos', qc_role: 'lab_personnel' }, ['certificates'])
    expect((await get()).status).toBe(500)
  })
})
