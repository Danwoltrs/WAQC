/**
 * The address of a session in staff links: its title and date
 * ("rich-2026-12-18") instead of its id. Two live sessions with the same
 * title on the same day: the first made keeps the plain address, the later
 * ones add the start of their id ("rich-2026-12-18-7ab39d"). Never the join
 * code: that one is meant to be unguessable. Pure, so the browser and the
 * server agree.
 */

export interface SlugRow {
  id: string
  title: string
  session_date: string
}

/** "Brazil Calibration · June" → "brazil-calibration-june": ASCII, lower case, hyphens. */
export function slugify(s: string, max = 60): string {
  return s
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '')
}

/** The title part; a title with no Latin letters or digits (say, all CJK) reads "calibration". */
const base = (title: string) => slugify(title) || 'calibration'

const SHORT = 6
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG = /^([a-z0-9-]+?)-(\d{4}-\d{2}-\d{2})(?:-([0-9a-f]{6}))?$/

export const isSessionId = (ref: string) => UUID.test(ref)

/** A session's address, with the start of its id when another session shares its title and day. */
export function sessionSlug(s: SlugRow, withId = false): string {
  return `${base(s.title)}-${s.session_date}${withId ? `-${s.id.slice(0, SHORT).toLowerCase()}` : ''}`
}

/** The parts of an address; null unless it ends in a real calendar date (the database would refuse 2026-13-45). */
export function parseSessionSlug(ref: string): { base: string; date: string; short: string | null } | null {
  const m = ref.trim().toLowerCase().match(SLUG)
  if (!m) return null
  const day = new Date(`${m[2]}T00:00:00Z`)
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== m[2]) return null
  return { base: m[1], date: m[2], short: m[3] ?? null }
}

/**
 * The session an address names among the live sessions on its day, oldest
 * first: the plain address is the oldest with that title, the longer one the
 * session whose id starts so.
 */
export function matchSlug<T extends SlugRow>(rows: T[], ref: string): T | null {
  const p = parseSessionSlug(ref)
  if (!p) return null
  const twins = rows.filter((r) => r.session_date === p.date && base(r.title) === p.base)
  return (p.short ? twins.find((r) => r.id.toLowerCase().startsWith(p.short!)) : twins[0]) ?? null
}

/** The address to show for `s`, given the live sessions on its day, oldest first. */
export function canonicalSlug(rows: SlugRow[], s: SlugRow): string {
  const first = rows.find((r) => r.session_date === s.session_date && base(r.title) === base(s.title))
  return sessionSlug(s, !!first && first.id !== s.id)
}
