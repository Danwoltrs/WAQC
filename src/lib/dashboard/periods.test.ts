import { describe, expect, it } from 'vitest'
import { countByWeek, lotsAWeek, periodWindows, waitTone, workingDaysWaiting } from './periods'

const now = new Date('2026-12-21T15:00:00Z') // a Monday, noon in Santos

describe('workingDaysWaiting', () => {
  it.each([
    ['today', '2026-12-21T12:00:00Z', 0],
    ['Friday', '2026-12-18T15:00:00Z', 1],
    ['Saturday', '2026-12-19T15:00:00Z', 1],
    ['late Sunday in Santos, already Monday in UTC', '2026-12-21T02:00:00Z', 1],
    ['last Monday', '2026-12-14T15:00:00Z', 5],
    ['three weeks ago', '2026-11-30T15:00:00Z', 15],
    ['a clock slightly ahead', '2026-12-21T15:05:00Z', 0],
  ])('%s', (_n, since, days) => expect(workingDaysWaiting(since, now)).toBe(days))

  it('does not grow over a weekend', () => {
    const friday = '2026-12-18T15:00:00Z'
    expect(workingDaysWaiting(friday, new Date('2026-12-19T15:00:00Z'))).toBe(0)
    expect(workingDaysWaiting(friday, new Date('2026-12-20T15:00:00Z'))).toBe(0)
  })
})

it('waitTone turns amber at 3 and red at 5', () => {
  expect([2, 3, 4, 5, 9].map(waitTone)).toEqual(['none', 'amber', 'amber', 'red', 'red'])
})

describe('periodWindows', () => {
  it('12 weeks is this week and the 11 before it', () => {
    const w = periodWindows('12w', now)
    expect(w.weeks).toHaveLength(12)
    expect(w.weeks[0]).toBe('2026-10-05')
    expect(w.weeks[11]).toBe('2026-12-21')
    expect(w.start).toBe('2026-10-05T03:00:00.000Z')
    expect(w.end).toBe(now.toISOString())
  })

  it('the period before has the same length, cut at the same point', () => {
    const w = periodWindows('12w', now)
    expect(w.prevStart).toBe('2026-07-13T03:00:00.000Z')
    expect(w.prevEnd).toBe('2026-09-28T15:00:00.000Z')
    expect(periodWindows('4w', now).start).toBe('2026-11-30T03:00:00.000Z')
    expect(periodWindows('4w', now).prevEnd).toBe('2026-11-23T15:00:00.000Z')
  })

  it('the year starts on 1 January in Santos', () => {
    const w = periodWindows('year', now)
    expect(w.start).toBe('2026-01-01T03:00:00.000Z')
    expect(w.prevStart).toBe('2025-01-01T03:00:00.000Z')
    expect(w.prevEnd).toBe('2025-12-21T15:00:00.000Z')
    expect(w.weeks[0]).toBe('2025-12-29') // the Monday of the week holding 1 January
    expect(w.weeks.at(-1)).toBe('2026-12-21')
  })

  it('late on Sunday in Santos still belongs to the old week', () => {
    expect(periodWindows('4w', new Date('2026-12-21T02:00:00Z')).weeks.at(-1)).toBe('2026-12-14')
  })
})

describe('weeks', () => {
  const lot = (decidedAt: string, rejected = false) => ({ decidedAt, rejected })
  it('puts a lot in the Santos week it was decided, and keeps empty weeks', () => {
    const weeks = ['2026-12-07', '2026-12-14', '2026-12-21']
    expect(countByWeek([
      lot('2026-12-21T02:00:00Z'), // Sunday night in Santos
      lot('2026-12-21T13:00:00Z'), lot('2026-12-21T14:00:00Z', true),
      lot('2026-11-01T14:00:00Z'), // outside
    ], weeks)).toEqual([
      { week: '2026-12-07', approved: 0, rejected: 0 },
      { week: '2026-12-14', approved: 1, rejected: 0 },
      { week: '2026-12-21', approved: 1, rejected: 1 },
    ])
  })

  it('lots a week ignores the running week', () => {
    expect(lotsAWeek([{ approved: 9, rejected: 1 }, { approved: 5, rejected: 0 }, { approved: 100, rejected: 0 }])).toBe(8)
    expect(lotsAWeek([{ approved: 3, rejected: 0 }])).toBe(0)
  })
})
