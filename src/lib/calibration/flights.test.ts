import { describe, expect, it } from 'vitest'
import {
  compactFlights, compactedFlight, currentFlight, flightOf, flightsOf, guestCanSee, hasFlights, orderWithin, rangeBetween, replaceFlightOrder,
} from './flights'
import { buildResults } from './stats'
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
