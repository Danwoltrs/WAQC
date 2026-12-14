import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, staff: true }))
const rpc = vi.hoisted(() => vi.fn())

vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
    rpc,
  }),
}))
vi.mock('@/lib/auth/sample-access', () => ({ isInternalStaff: async () => state.staff }))

import { GET } from './route'

beforeEach(() => {
  state.user = { id: 'u1' }
  state.staff = true
  rpc.mockReset()
  rpc.mockResolvedValue({ data: [], error: null })
})

describe('GET /api/reports/companies', () => {
  it('401 without a session', async () => {
    state.user = null
    expect((await GET()).status).toBe(401)
  })
  it('403 for non-staff, without calling the rpc', async () => {
    state.staff = false
    expect((await GET()).status).toBe(403)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('200 for staff', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ companies: [] })
  })
})
