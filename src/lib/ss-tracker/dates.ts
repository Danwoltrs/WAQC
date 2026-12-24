const TZ = 'America/Sao_Paulo'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

export function todayInBrazil(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** A date-only value unchanged; a timestamp as its day in Brazil; null when unreadable. */
export function toBrazilDate(d: string): string | null {
  if (DATE_ONLY.test(d)) return d
  const t = new Date(d)
  return Number.isNaN(t.getTime()) ? null : todayInBrazil(t)
}

export function formatDayMonth(d: string | null): string {
  if (!d) return ''
  const day = toBrazilDate(d)
  if (!day) return ''
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`
}

function utcMs(d: string): number {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, day)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utcMs(to) - utcMs(from)) / 86400000)
}

export function addDays(d: string, n: number): string {
  return new Date(utcMs(d) + n * 86400000).toISOString().slice(0, 10)
}

export function monthKey(raw: string | null): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(raw ?? '')
  return m ? `${m[1]}-${m[2]}` : null
}

export function monthEnd(key: string): string {
  const [y, m] = key.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${key}-${String(last).padStart(2, '0')}`
}

export function formatShipMonth(key: string | null): string {
  if (!key) return ''
  const m = /^(\d{4})-(\d{2})$/.exec(key)
  if (!m) return key
  const i = Number(m[2]) - 1
  if (i < 0 || i > 11) return key
  return `${MONTHS[i]} ${m[1].slice(2)}`
}

/** 'YYYY-MM-DD' as 'dd/mm/yyyy', without a timezone shift; '' when it is not a date-only value. */
export function formatDayMonthYear(d: string | null): string {
  const m = DATE_ONLY.exec(d ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

const TYPED_DATE = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/
// "~6 months" either side of today: a dd/mm is the one of last year, this year or next nearest today.
const NEAREST_WITHIN_DAYS = 183

function isoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function isCalendarDay(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}

/**
 * A typed stuffing date, 'dd/mm', 'dd/mm/yy' or 'dd/mm/yyyy' ('/', '.' or '-' between), as 'YYYY-MM-DD'.
 * Without a year: that day in last year, this year or next, whichever is nearest `today` within ~6 months
 * (28/12 typed on 10 Jan is last December's; 05/01 typed on 22 Dec is next January's); on a tie, the
 * future one. Null when it is not a day on the calendar.
 */
export function parseTypedDate(text: string, today: string): string | null {
  const m = TYPED_DATE.exec(text.trim())
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2])
  if (m[3]) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
    return isCalendarDay(year, month, day) ? isoDate(year, month, day) : null
  }
  const thisYear = Number(today.slice(0, 4))
  let best: { date: string; away: number } | null = null
  // Next year first, so a tie keeps the future date.
  for (const year of [thisYear + 1, thisYear, thisYear - 1]) {
    if (!isCalendarDay(year, month, day)) continue
    const date = isoDate(year, month, day)
    const away = Math.abs(daysBetween(today, date))
    if (away <= NEAREST_WITHIN_DAYS && (best == null || away < best.away)) best = { date, away }
  }
  return best?.date ?? null
}
