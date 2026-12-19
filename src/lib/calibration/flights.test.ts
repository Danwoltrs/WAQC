import { describe, expect, it } from 'vitest'
import {
  compactFlights, compactedFlight, compactedLocks, currentFlight, flightOf, flightsOf, guestCanSee, hasFlights, isLocked, keepLockedOrder, lockedList,
  orderWithin, rangeBetween, replaceFlightOrder,
} from './flights'
import { buildResults } from './stats'
import { overallRanking } from './report'
import type { CalibrationSample } from './types'
import { builtinForm } from './forms'

const lot = (id: string, flight?: number | null) => ({ id, flight })

describe('flights', () => {
  it('reads a lot without a flight as flight 1', () => {
    expect(flightOf({})).toBe(1)
    expect(flightOf({ flight: null })).toBe(1)
    expect(flightOf({ flight: 0 })).toBe(1)
    expect(flightOf({ flight: 3 })).toBe(3)
    expect(flightsOf([])).toEqual([1])
    expect(flightsOf([lot('a', 3), lot('b'), lot('c', 3)])).toEqual([1, 3])
    expect(hasFlights([lot('a'), lot('b', 1)])).toBe(false)
    expect(hasFlights([lot('a'), lot('b', 2)])).toBe(true)
  })

  it('keeps the active flight to one that has lots', () => {
    const lots = [lot('a', 1), lot('b', 2), lot('c', 4)]
    expect(currentFlight(lots, 2)).toBe(2)
    expect(currentFlight(lots, 3)).toBe(2) // emptied: the one before it
    expect(currentFlight(lots, null)).toBe(1)
    expect(currentFlight([lot('a', 2)], 1)).toBe(2) // nothing before: the first
    expect(guestCanSee(lot('b', 2), 2)).toBe(true)
    expect(guestCanSee(lot('c', 4), 2)).toBe(false)
  })

  it('closes the gap an emptied flight leaves', () => {
    const lots = [lot('a', 1), lot('b', 3), lot('c', 3), lot('d', 5)]
    expect(Object.fromEntries(compactFlights(lots))).toEqual({ b: 2, c: 2, d: 3 })
    expect(compactedFlight(lots, 5)).toBe(3)
    expect(compactedFlight(lots, 4)).toBe(2)
    expect(compactFlights([lot('a', 1), lot('b', 2)]).size).toBe(0)
  })

  it('selects a range either way (Shift-click)', () => {
    const ids = ['a', 'b', 'c', 'd', 'e']
    expect(rangeBetween(ids, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeBetween(ids, 'd', 'b')).toEqual(['b', 'c', 'd'])
    expect(rangeBetween(ids, 'gone', 'c')).toEqual(['c'])
  })

  it('ranks one flight without touching the others', () => {
    const order = ['a1', 'a2', 'b2', 'b1']
    expect(orderWithin(order, ['b1', 'b2'])).toEqual(['b2', 'b1'])
    expect(replaceFlightOrder(order, ['b1', 'b2'], ['b1', 'b2'])).toEqual(['a1', 'a2', 'b1', 'b2'])
    expect(replaceFlightOrder(order, ['a1', 'a2'], ['a2', 'a1'])).toEqual(['a2', 'a1', 'b2', 'b1'])
    // a flight not ranked yet goes last
    expect(replaceFlightOrder(['a1', 'a2'], ['b1', 'b2'], ['b2'])).toEqual(['a1', 'a2', 'b2'])
    // only the flight's own lots are taken
    expect(replaceFlightOrder(['a1'], ['b1'], ['b1', 'a1'])).toEqual(['a1', 'b1'])
  })

  it('gives Borda points within each flight', () => {
    const res = buildResults({
      form: builtinForm('simple-5-point')!,
      cups: 3,
      samples: [{ id: 'a1', position: 1, flight: 1 }, { id: 'a2', position: 2, flight: 1 }, { id: 'b1', position: 3, flight: 2 }, { id: 'b2', position: 4, flight: 2 }, { id: 'b3', position: 5, flight: 2 }],
      participants: [
        { id: 'g1', company: null, is_host: false, preference_order: ['a2', 'a1', 'b3', 'b1', 'b2'] },
        { id: 'g2', company: null, is_host: false, preference_order: ['a2', 'a1'] },
      ],
      scores: [],
    })
    expect(res.ranking.map((r) => [r.sample_id, r.flight, r.points])).toEqual([
      ['a2', 1, 4], ['a1', 1, 2],
      ['b3', 2, 3], ['b1', 2, 2], ['b2', 2, 1],
    ])
    expect(res.flights).toEqual([{ flight: 1, voters: 2 }, { flight: 2, voters: 1 }])
    expect(res.voters).toBe(2)
  })
})

describe('flight locks', () => {
  it('reads the stored locks: whole flights, once each, in order', () => {
    expect(lockedList(null)).toEqual([])
    expect(lockedList('1')).toEqual([])
    expect(lockedList([3, 1, 1, 0, 2.5, 100, '2'])).toEqual([1, 3])
  })

  it('knows a lot in a locked flight', () => {
    expect(isLocked([2], lot('a', 2))).toBe(true)
    expect(isLocked([2], lot('a', 1))).toBe(false)
    expect(isLocked([1], lot('a'))).toBe(true)
  })

  it('keeps a lock on the same lots when flights close up', () => {
    // flight 2 emptied: 3 becomes 2, and its lock goes with it
    const lots = [lot('a', 1), lot('b', 3), lot('c', 4)]
    expect(compactedLocks(lots, [1, 3])).toEqual([1, 2])
    // a locked flight with no lots left drops its lock
    expect(compactedLocks(lots, [2, 4])).toEqual([3])
  })

  it('keeps a locked flight’s ranking as it was', () => {
    const lots = [lot('a', 1), lot('b', 1), lot('c', 2), lot('d', 2)]
    const before = ['b', 'a', 'c']
    // flight 1 is locked: a new order there is ignored, flight 2 changes
    expect(keepLockedOrder(before, ['a', 'b', 'd', 'c'], lots, [1])).toEqual(['b', 'a', 'd', 'c'])
    // nothing ranked before the lock: nothing can be added
    expect(keepLockedOrder([], ['a', 'b', 'c'], lots, [1])).toEqual(['c'])
    // the guest's order dropping a locked flight does not drop it
    expect(keepLockedOrder(before, ['d', 'c'], lots, [1])).toEqual(['d', 'c', 'b', 'a'])
    expect(keepLockedOrder(before, ['a', 'b', 'd'], lots, [])).toEqual(['a', 'b', 'd'])
  })
})

describe('overallRanking', () => {
  // Flight 1 has three lots, flight 2 two; four voters ranked flight 1, two ranked flight 2.
  const sample = (id: string, flight: number) => ({ sample: { id, flight } as CalibrationSample })
  const report = {
    lots: [sample('a', 1), sample('b', 1), sample('c', 1), sample('d', 2), sample('e', 2)],
    flights: [{ flight: 1, voters: 4 }, { flight: 2, voters: 2 }],
    ranking: [
      { sample_id: 'a', flight: 1, points: 10, first_votes: 2 },
      { sample_id: 'b', flight: 1, points: 9, first_votes: 2 },
      { sample_id: 'c', flight: 1, points: 5, first_votes: 0 },
      { sample_id: 'd', flight: 2, points: 4, first_votes: 2 },
      { sample_id: 'e', flight: 2, points: 2, first_votes: 0 },
    ],
  }

  it('puts every flight on one scale: points over the most the flight could give', () => {
    const all = overallRanking(report)
    expect(all.map((r) => r.sample_id)).toEqual(['d', 'a', 'b', 'e', 'c'])
    // d: first for both voters of a two-lot flight, 4 of 2 × 2
    expect(all[0].share).toBe(1)
    // a: 10 of 3 × 4
    expect(all[1].share).toBeCloseTo(10 / 12)
    expect(all[3].share).toBe(0.5)
  })

  it('breaks a tie on the lot more voters put first', () => {
    const tied = overallRanking({
      ...report,
      ranking: [
        { sample_id: 'c', flight: 1, points: 6, first_votes: 0 },
        { sample_id: 'a', flight: 1, points: 6, first_votes: 1 },
      ],
    })
    expect(tied.map((r) => r.sample_id)).toEqual(['a', 'c'])
    expect(tied.map((r) => r.place)).toEqual([1, 2])
  })

  it('gives lots tied on share and first choices the same place', () => {
    const tied = overallRanking({
      ...report,
      ranking: [
        { sample_id: 'a', flight: 1, points: 12, first_votes: 4 },
        { sample_id: 'd', flight: 2, points: 4, first_votes: 2 },
        { sample_id: 'b', flight: 1, points: 6, first_votes: 0 },
      ],
    })
    expect(tied.map((r) => [r.sample_id, r.place])).toEqual([['a', 1], ['d', 1], ['b', 3]])
  })
})
