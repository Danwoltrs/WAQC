import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null, staff: true }))
const rpc = vi.hoisted(() => vi.fn())
const fallback = vi.hoisted(() => vi.fn())

vi.mock('@/lib/supabase-server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
    rpc,
  }),
}))
vi.mock('@/lib/auth/sample-access', () => ({ isInternalStaff: async () => state.staff }))
vi.mock('@/lib/reports/report-company-fallback', () => ({ fetchReportCompanyRows: fallback }))

import { GET } from './route'

beforeEach(() => {
  state.user = { id: 'u1' }
  state.staff = true
  rpc.mockReset()
  rpc.mockResolvedValue({ data: [], error: null })
  fallback.mockReset()
})

const OFI_ROW = {
  company_id: 'ofi', display_name: 'OFI', is_qc_client: false,
  has_client_role: false, has_importer_role: true, has_roaster_role: false,
  certs_3m: 110, certs_6m: 253, certs_12m: 277,
}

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
    expect(fallback).not.toHaveBeenCalled()
  })
  it('builds the list in the app when the database function is missing', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.report_company_options' } })
    fallback.mockResolvedValue([OFI_ROW])
    const res = await GET()
    expect(res.status).toBe(200)
    expect((await res.json()).companies).toEqual([
      { id: 'ofi', label: 'OFI', roles: ['Importer'], certs3m: 110, certs6m: 253, certs12m: 277 },
    ])
  })
  it('500 when both the function and the fallback fail', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'missing' } })
    fallback.mockRejectedValue(new Error('certificates read failed'))
    expect((await GET()).status).toBe(500)
  })
})
