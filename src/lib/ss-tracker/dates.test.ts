import { describe, expect, it } from 'vitest'
import {
  addDays, daysBetween, formatDayMonth, formatDayMonthYear, formatShipMonth, monthEnd, monthKey, parseTypedDate, toBrazilDate,
  todayInBrazil,
} from './dates'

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
  it('parseTypedDate reads dd/mm in today\'s year', () => {
    expect(parseTypedDate('20/12', '2026-12-21')).toBe('2026-12-20')
    expect(parseTypedDate(' 3/1 ', '2026-06-10')).toBe('2026-01-03')
    expect(parseTypedDate('28.12', '2026-12-21')).toBe('2026-12-28')
  })
  it('parseTypedDate takes the dd/mm nearest today: last year, this year or next', () => {
    // A stuffing that just happened, typed in January, stays in December.
    expect(parseTypedDate('28/12', '2027-01-10')).toBe('2026-12-28')
    expect(parseTypedDate('05/01', '2026-12-22')).toBe('2027-01-05')
    // 175 days ahead beats 190 days back.
    expect(parseTypedDate('15/06', '2026-12-22')).toBe('2027-06-15')
    expect(parseTypedDate('25/06', '2026-12-21')).toBe('2026-06-25')
    expect(parseTypedDate('29/02', '2027-12-01')).toBe('2028-02-29')
  })
  it('parseTypedDate takes the future date on an exact tie', () => {
    // 1 Mar 2027 is 183 days before 31 Aug 2027, 1 Mar 2028 is 183 days after it.
    expect(parseTypedDate('01/03', '2027-08-31')).toBe('2028-03-01')
  })
  it('parseTypedDate finds no 29/02 within ~6 months of today', () => {
    expect(parseTypedDate('29/02', '2026-06-01')).toBeNull()
  })
  it('parseTypedDate takes a typed year as typed', () => {
    expect(parseTypedDate('05/01/2026', '2026-12-21')).toBe('2026-01-05')
    expect(parseTypedDate('05/01/27', '2026-12-21')).toBe('2027-01-05')
  })
  it('parseTypedDate refuses what is not a day on the calendar', () => {
    for (const text of ['', '20', '32/12', '30/02', '29/02/2027', '00/05', '12/13', '2026-12-20', '20/12/226', 'tomorrow']) {
      expect(parseTypedDate(text, '2026-12-21')).toBeNull()
    }
  })
  it('formatDayMonthYear writes a date-only value as dd/mm/yyyy', () => {
    expect(formatDayMonthYear('2027-01-05')).toBe('05/01/2027')
    expect(formatDayMonthYear(null)).toBe('')
  })
})
