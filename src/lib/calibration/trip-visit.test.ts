import { describe, expect, it, vi } from 'vitest'

vi.mock('./label-photos', () => ({ loadLabelPhotoRows: vi.fn(async () => []), signedLabelPhotos: vi.fn(async () => ({})) }))
vi.mock('./server', async (orig) => ({ ...(await orig<typeof import('./server')>()), loadReport: vi.fn() }))

import { loadTripVisitCalibrations, tripVisitLots } from './trip-visit'

const lot = (id: string, position: number) => ({ sample: { id, position, flight: 1, name: id.toUpperCase(), farm: null, producer: null, origin: null, region: null, exporter: null, reference: null } })

describe('tripVisitLots', () => {
  it('orders by place, unranked last, with photos and means attached', () => {
    const report: any = {
      lots: [lot('a', 1), lot('b', 2), lot('c', 3)],
      ranking: [
        { sample_id: 'b', flight: 1, points: 6, first_votes: 2 },
        { sample_id: 'a', flight: 1, points: 3, first_votes: 0 },
      ],
      flights: [{ flight: 1, voters: 2 }],
      standings: { lots: [{ sample_id: 'a', mean: 82.5 }, { sample_id: 'b', mean: 84 }] },
    }
    const out = tripVisitLots(report, { a: [{ id: 'p', url: 'u' }] }, 'en')
    expect(out.map((l) => [l.sample_id, l.place])).toEqual([['b', 1], ['a', 2], ['c', null]])
    expect(out[1].photos).toEqual([{ id: 'p', url: 'u' }])
    expect(out[1].mean).toBe(82.5)
    expect(out[2].mean).toBeNull()
  })
})

function fakeDb(sessions: any[]) {
  const calls: string[] = []
  const d: any = {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: (c: string) => { calls.push(`${table}.eq.${c}`); return q },
        is: (c: string) => { calls.push(`${table}.is.${c}`); return q },
        order: () => q,
        then: (res: any) => res({ data: table === 'calibration_sessions' ? sessions : [{ id: 'x' }, { id: 'y' }], error: null }),
      }
      return q
    },
  }
  return { d, calls }
}

import { builtinForms } from './forms'
const form = builtinForms()[0]
const row = (over: any) => ({ id: 'S1', code: 'abcdefghij', title: 'T', session_date: '2026-12-19', status: 'open', blind: true, cups_per_sample: 5, form, created_at: 'x', trip_plan_item_id: 'item', ...over })

describe('loadTripVisitCalibrations', () => {
  it('links staff to QC, hides it from guests, and filters deleted sessions', async () => {
    const { d, calls } = fakeDb([row({})])
    const staff = await loadTripVisitCalibrations(d, 'item', 'staff', 'https://qc.wolthers.com')
    expect(staff).toHaveLength(1)
    expect(staff[0].qc_url).toBe('https://qc.wolthers.com/calibration/S1')
    expect(staff[0]).toMatchObject({ lots: 2, cuppers: 2, results: null })
    expect((await loadTripVisitCalibrations(d, 'item', 'guest', 'https://qc.wolthers.com'))[0].qc_url).toBeNull()
    expect(calls).toContain('calibration_sessions.is.deleted_at')
    expect(calls).toContain('calibration_sessions.eq.trip_plan_item_id')
    expect(calls).toContain('calibration_participants.is.removed_at')
  })
})
