import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, formatDayMonth, formatShipMonth, monthEnd, monthKey, toBrazilDate, todayInBrazil } from './dates'

describe('dates', () => {
  it('formatDayMonth never shifts a date-only value', () => {
    expect(formatDayMonth('2026-12-20')).toBe('20/12')
    expect(formatDayMonth('2026-12-21T01:30:00Z')).toBe('20/12')
    expect(formatDayMonth(null)).toBe('')
  })
  it('todayInBrazil', () => {
    expect(todayInBrazil(new Date('2026-12-21T02:00:00Z'))).toBe('2026-12-20')
  })
  it('toBrazilDate keeps a date-only value and moves a timestamp to the Brazil day', () => {
    expect(toBrazilDate('2026-12-20')).toBe('2026-12-20')
    expect(toBrazilDate('2026-12-21T01:30:00Z')).toBe('2026-12-20')
    expect(toBrazilDate('2026-12-21T12:00:00+00:00')).toBe('2026-12-21')
    expect(toBrazilDate('not a date')).toBeNull()
  })
  it('daysBetween and addDays', () => {
    expect(daysBetween('2026-12-17', '2026-12-21')).toBe(4)
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
  })
  it('month helpers', () => {
    expect(monthKey('2026-12-01')).toBe('2026-12')
    expect(monthKey('Dec/26')).toBeNull()
    expect(monthEnd('2026-02')).toBe('2026-02-28')
    expect(formatShipMonth('2026-12')).toBe('Dec 26')
    expect(formatShipMonth('Dec/26')).toBe('Dec/26')
    expect(formatShipMonth(null)).toBe('')
  })
})
