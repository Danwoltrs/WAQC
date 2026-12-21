import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ gate: null as any, session: vi.fn(), pdf: vi.fn() }))
vi.mock('@/lib/portal/qc-portal-gate', async (orig) => ({ ...(await orig<any>()), requireQcPortal: async () => m.gate }))
vi.mock('@/lib/calibration/portal', () => ({ portalSession: (...a: any[]) => m.session(...a) }))
vi.mock('@/lib/calibration/guest-pdf', () => ({ guestReportPdf: (...a: any[]) => m.pdf(...a) }))

import { GET } from './route'

const CO = '11111111-1111-4111-8111-111111111111'
const SID = '33333333-3333-4333-8333-333333333333'
const admin = {}

const call = (id = SID, qs = '') => GET({ url: `http://x/?company=${CO}${qs}` } as any, { params: Promise.resolve({ id }) })

beforeEach(() => {
  m.pdf.mockReset().mockResolvedValue(new Response('pdf'))
  m.session.mockReset().mockResolvedValue({ id: SID })
  m.gate = { ok: true, ctx: { admin, companyId: CO } }
})

describe('GET /api/portal/calibrations/[id]/report', () => {
  it('serves the guest report in the asked language', async () => {
    const res = await call(SID, '&lang=zh')
    expect(res.status).toBe(200)
    expect(m.session).toHaveBeenCalledWith(admin, CO, SID)
    expect(m.pdf).toHaveBeenCalledWith(admin, { id: SID }, 'zh')
  })
  it('passes no language when none is given or it is unknown', async () => {
    await call(SID)
    expect(m.pdf.mock.calls[0][2]).toBeNull()
    await call(SID, '&lang=xx')
    expect(m.pdf.mock.calls[1][2]).toBeNull()
  })
  it('404s for a session the company did not take part in', async () => {
    m.session.mockResolvedValue(null)
    expect((await call()).status).toBe(404)
    expect(m.pdf).not.toHaveBeenCalled()
  })
  it('404s for a non-UUID id', async () => {
    expect((await call('nope')).status).toBe(404)
    expect(m.session).not.toHaveBeenCalled()
  })
  it('passes the gate refusal through', async () => {
    m.gate = { ok: false, response: new Response('no', { status: 401 }) }
    expect((await call()).status).toBe(401)
  })
})
