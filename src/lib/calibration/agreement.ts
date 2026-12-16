/**
 * Table agreement on a lot's flavors: for every flavor named, which of the
 * cuppers named it, drawn as one dot per cupper beside the flavor wheel (the
 * TV report, its PDF and the results screen). Pure, so the three draw the
 * same rows and the same wheel.
 */

export interface NamedDescriptor {
  key: string
  path: string[]
  /** Cuppers who named it. */
  count: number
  /** Their participant ids; absent on the all-lots roll-up. */
  by?: string[]
}

export interface AgreementRow {
  key: string
  path: string[]
  count: number
  /** How many of them are the Wolthers reference. */
  hosts: number
  /** The reader named it (a guest's own copy). */
  me: boolean
}

export function agreementRows(
  descriptors: NamedDescriptor[],
  hostIds: ReadonlySet<string>,
  meId: string | null,
): AgreementRow[] {
  return descriptors
    .map((d) => ({
      key: d.key,
      path: d.path,
      count: d.count,
      hosts: (d.by ?? []).filter((id) => hostIds.has(id)).length,
      me: meId !== null && (d.by ?? []).includes(meId),
    }))
    .sort((a, b) => b.count - a.count || b.hosts - a.hosts || a.key.localeCompare(b.key))
}

/** The first `max` rows get dots; the rest are listed by name under them. */
export function splitRows<T>(rows: T[], max: number): { shown: T[]; rest: T[] } {
  return rows.length <= max ? { shown: rows, rest: [] } : { shown: rows.slice(0, max), rest: rows.slice(max) }
}

export type Dot = 'host' | 'me' | 'cupper' | 'none'

/** A row's dots, left to right: the Wolthers reference, the reader, the other cuppers, then the ones who did not name it. */
export function dots(row: Pick<AgreementRow, 'count' | 'hosts' | 'me'>, total: number): Dot[] {
  const hosts = Math.min(row.hosts, row.count)
  const me = row.me && row.count > hosts ? 1 : 0
  const out: Dot[] = []
  for (let k = 0; k < Math.max(total, row.count); k++) {
    out.push(k < hosts ? 'host' : k < hosts + me ? 'me' : k < row.count ? 'cupper' : 'none')
  }
  return out
}

/** Past this many cuppers a row is a bar, not dots: the dots would be specks. */
export const MAX_DOTS = 24

/**
 * Cuppers behind every wheel wedge, keyed by `path.join('>')`: a family or
 * subcategory counts each cupper once, however many of its flavors they
 * named. Without ids (the all-lots roll-up) the counts are summed instead.
 */
export function wedgeCounts(descriptors: NamedDescriptor[]): Map<string, number> {
  const ids = new Map<string, Set<string>>()
  const sums = new Map<string, number>()
  for (const d of descriptors) {
    for (let k = 1; k <= d.path.length; k++) {
      const key = d.path.slice(0, k).join('>')
      if (d.by) {
        const set = ids.get(key) ?? new Set<string>()
        for (const id of d.by) set.add(id)
        ids.set(key, set)
      } else {
        sums.set(key, (sums.get(key) ?? 0) + d.count)
      }
    }
  }
  const out = new Map<string, number>()
  for (const [key, set] of ids) out.set(key, set.size)
  for (const [key, n] of sums) out.set(key, (out.get(key) ?? 0) + n)
  return out
}

/**
 * How strongly a wedge is coloured, 0 (not named) to 1: half strength for a
 * single cupper, full once six in ten of the table named it.
 */
export function wedgeDepth(count: number, total: number): number {
  if (count <= 0) return 0
  return 0.5 + 0.5 * Math.min(1, count / Math.max(1, total * 0.6))
}

/** A hex colour mixed toward white by `amount` (0 keeps it, 1 is white): a solid fill for print. */
export function mixWhite(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#efeee9'
  const n = parseInt(m[1], 16)
  const mix = (c: number) => Math.round(c + (255 - c) * Math.max(0, Math.min(1, amount)))
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => mix(c).toString(16).padStart(2, '0')).join('')
}
