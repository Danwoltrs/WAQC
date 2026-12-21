import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { reportSignature } from '@/lib/calibration/trips-secret'

const SECRET = 'test-secret-0123456789-abcdefghijklmnop'
const ID = '11111111-1111-4111-8111-111111111111'
let session: any = null

vi.mock('@/lib/calibration/server', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/server')>()),
  db: () => ({}),
  loadSessionById: vi.fn(async () => session),
}))
const pdf = vi.fn(async () => new NextResponse('PDF', { status: 200 }))
vi.mock('@/lib/calibration/guest-pdf', () => ({ guestReportPdf: (...a: any[]) => (pdf as any)(...a) }))

import { GET } from './route'

const exp = () => Math.floor(Date.now() / 1000) + 600
const ask = (lang: string, e: number, sig: string) =>
  GET(new NextRequest(`https://qc.wolthers.com/api/calibrate/trips/report/${ID}?lang=${lang}&exp=${e}&sig=${sig}`), { params: Promise.resolve({ sessionId: ID }) })

describe('report route', () => {
  const was = process.env.TRIPS_QC_SECRET
  beforeEach(() => { process.env.TRIPS_QC_SECRET = SECRET; session = { id: ID, status: 'revealed', trip_plan_item_id: 'item' }; pdf.mockClear() })
  afterEach(() => { if (was === undefined) delete process.env.TRIPS_QC_SECRET; else process.env.TRIPS_QC_SECRET = was })

  it('is 503 without the secret', async () => {
    delete process.env.TRIPS_QC_SECRET
    const e = exp()
    expect((await ask('pt', e, reportSignature(ID, 'pt', e, SECRET))).status).toBe(503)
  })
  it('is 403 before the reveal', async () => {
    session.status = 'open'
    const e = exp()
    const res = await ask('pt', e, reportSignature(ID, 'pt', e, SECRET))
    expect(res.status).toBe(403)
    expect(pdf).not.toHaveBeenCalled()
  })
  it('is 404 when the visit is gone', async () => {
    session.trip_plan_item_id = null
    const e = exp()
    expect((await ask('pt', e, reportSignature(ID, 'pt', e, SECRET))).status).toBe(404)
  })
  it('is 404 when the session is missing', async () => {
    session = null
    const e = exp()
    expect((await ask('pt', e, reportSignature(ID, 'pt', e, SECRET))).status).toBe(404)
  })
  it('is 403 on a tampered, expired or far-ahead link', async () => {
    const e = exp()
    const sig = reportSignature(ID, 'pt', e, SECRET)
    expect((await ask('pt', e, sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0'))).status).toBe(403)
    expect((await ask('en', e, sig)).status).toBe(403)
    const past = e - 1200
    expect((await ask('pt', past, reportSignature(ID, 'pt', past, SECRET))).status).toBe(403)
    const far = e + 1000
    expect((await ask('pt', far, reportSignature(ID, 'pt', far, SECRET))).status).toBe(403)
    expect(pdf).not.toHaveBeenCalled()
  })
  it('serves the guest PDF for a good, revealed link', async () => {
    const e = exp()
    const res = await ask('pt', e, reportSignature(ID, 'pt', e, SECRET))
    expect(res.status).toBe(200)
    expect(pdf).toHaveBeenCalledWith(expect.anything(), session, 'pt')
  })
})
