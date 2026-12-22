/**
 * Days, weeks and periods of the main page. Everything follows Santos time in
 * every laboratory, as the reports do, and weeks start on Monday. No function
 * here reads the clock: `now` is always passed in.
 */
import { reportDay, saoPauloMidnight } from '@/lib/reports/periods'

const DAY = 86_400_000
const asUtc = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`)
const asYmd = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** The Monday (YYYY-MM-DD) of the week holding this day. */
function mondayOf(ymd: string): string {
  const ms = asUtc(ymd)
  return asYmd(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY)
}

/**
 * Working days (Monday to Friday) since an instant: something from Friday has
 * waited one day on Monday. Holidays are not known, so they count.
 */
export function workingDaysWaiting(sinceIso: string, now: Date): number {
  const today = asUtc(reportDay(now.toISOString()))
  let days = 0
  for (let d = asUtc(reportDay(sinceIso)) + DAY; d <= today; d += DAY) {
    const weekday = new Date(d).getUTCDay()
    if (weekday !== 0 && weekday !== 6) days += 1
  }
  return days
}

export type WaitTone = 'none' | 'amber' | 'red'

export function waitTone(days: number): WaitTone {
  return days >= 5 ? 'red' : days >= 3 ? 'amber' : 'none'
}

export type AllLabsPeriod = '4w' | '12w' | 'year'

export interface PeriodWindows {
  /** ISO instants; the ends are exclusive. */
  start: string
  end: string
  prevStart: string
  prevEnd: string
  /** The Monday of every week touched, oldest first. */
  weeks: string[]
}

/**
 * The period up to `now`, and the one before it. 4 and 12 weeks are this week
 * plus the 3 or 11 before it. The one before has the same length and stops at
 * the same point, so a half-finished week is compared with half a week.
 */
export function periodWindows(period: AllLabsPeriod, now: Date): PeriodWindows {
  const today = reportDay(now.toISOString())
  const thisMonday = mondayOf(today)
  if (period === 'year') {
    const year = Number(today.slice(0, 4))
    const prevEnd = new Date(now)
    prevEnd.setUTCFullYear(prevEnd.getUTCFullYear() - 1)
    return {
      start: saoPauloMidnight(`${year}-01-01`),
      end: now.toISOString(),
      prevStart: saoPauloMidnight(`${year - 1}-01-01`),
      prevEnd: prevEnd.toISOString(),
      weeks: weeksBetween(mondayOf(`${year}-01-01`), thisMonday),
    }
  }
  const count = period === '4w' ? 4 : 12
  const first = asYmd(asUtc(thisMonday) - (count - 1) * 7 * DAY)
  const shift = count * 7 * DAY
  return {
    start: saoPauloMidnight(first),
    end: now.toISOString(),
    prevStart: saoPauloMidnight(asYmd(asUtc(first) - shift)),
    prevEnd: new Date(now.getTime() - shift).toISOString(),
    weeks: weeksBetween(first, thisMonday),
  }
}

function weeksBetween(first: string, last: string): string[] {
  const weeks: string[] = []
  for (let d = asUtc(first); d <= asUtc(last); d += 7 * DAY) weeks.push(asYmd(d))
  return weeks
}

export interface WeekCount {
  week: string
  approved: number
  rejected: number
}

/** Approved and rejected lots per week; a week with nothing stays, at zero. */
export function countByWeek(lots: Array<{ decidedAt: string; rejected: boolean }>, weeks: string[]): WeekCount[] {
  const byWeek = new Map(weeks.map((week) => [week, { week, approved: 0, rejected: 0 }]))
  for (const lot of lots) {
    const row = byWeek.get(mondayOf(reportDay(lot.decidedAt)))
    if (row) row[lot.rejected ? 'rejected' : 'approved'] += 1
  }
  return [...byWeek.values()]
}

/** Average lots decided per complete week: the running week (the last) is left out. */
export function lotsAWeek(weeks: Array<{ approved: number; rejected: number }>): number {
  const complete = weeks.slice(0, -1)
  if (complete.length === 0) return 0
  return Math.round(complete.reduce((n, w) => n + w.approved + w.rejected, 0) / complete.length)
}
