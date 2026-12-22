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
