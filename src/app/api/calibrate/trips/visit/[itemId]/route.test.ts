import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { builtinForms } from '@/lib/calibration/forms'

const SECRET = 'test-secret-0123456789-abcdefghijklmnop'
const ITEM = '22222222-2222-4222-8222-222222222222'
let sessions: any[] = []
const calls: string[] = []

vi.mock('@/lib/calibration/server', async (orig) => {
  const real = await orig<typeof import('@/lib/calibration/server')>()
  const d: any = {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        is: (c: string) => { calls.push(`${table}.is.${c}`); return q },
        order: () => q,
        then: (res: any) => res({ data: table === 'calibration_sessions' ? sessions : [], error: null }),
      }
      return q
    },
  }
  return { ...real, db: () => d, loadReport: vi.fn(async () => { throw new Error('no report before the reveal') }) }
})

import { GET } from './route'

const row = (over: any = {}) => ({ id: 'S1', code: 'abcdefghij', title: 'T', session_date: '2026-12-19', status: 'open', blind: true, cups_per_sample: 5, form: builtinForms()[0], created_at: 'x', ...over })
const ask = (query = '', headers: Record<string, string> = { 'x-trips-secret': SECRET }) =>
  GET(new NextRequest(`https://qc.wolthers.com/api/calibrate/trips/visit/${ITEM}${query}`, { headers }), { params: Promise.resolve({ itemId: ITEM }) })

describe('visit route', () => {
  const was = process.env.TRIPS_QC_SECRET
  beforeEach(() => { process.env.TRIPS_QC_SECRET = SECRET; sessions = [row()]; calls.length = 0; delete process.env.NEXT_PUBLIC_SITE_URL; delete process.env.NEXT_PUBLIC_APP_URL })
  afterEach(() => { if (was === undefined) delete process.env.TRIPS_QC_SECRET; else process.env.TRIPS_QC_SECRET = was })

  it('is 503 without the secret', async () => {
    delete process.env.TRIPS_QC_SECRET
    expect((await ask('?view=staff')).status).toBe(503)
  })
  it('is 401 on a wrong or missing header', async () => {
    expect((await ask('?view=staff', { 'x-trips-secret': 'wrong' })).status).toBe(401)
    expect((await ask('?view=staff', {})).status).toBe(401)
  })
  it('gives staff the QC link, from the request origin', async () => {
    const body = await (await ask('?view=staff')).json()
    expect(body.calibrations[0].qc_url).toBe('https://qc.wolthers.com/calibration/S1')
  })
  it('gives guests no link and, for a blind open session, no results', async () => {
    const body = await (await ask('?view=guest')).json()
    expect(body.calibrations[0].qc_url).toBeNull()
    expect(body.calibrations[0].results).toBeNull()
  })
  it('treats no view as guest, and skips deleted sessions', async () => {
    const body = await (await ask('')).json()
    expect(body.calibrations[0].qc_url).toBeNull()
    expect(calls).toContain('calibration_sessions.is.deleted_at')
  })
})
