import type { AttributeScaleType } from '@/types/attribute-scales'
import { scaleValues } from './forms'
import { quarter } from './stats'
import type { CalibrationForm } from './types'

/**
 * The attributes of a lot, every cupper's value on each: the radar with the
 * table's range (a personal calibration) and the grid of every cupper against
 * the Wolthers reference (when the table shares results). Pure, so the PDF,
 * the TV and the results tab draw the same thing.
 */

export type Who = 'host' | 'me' | 'cupper'

export interface AttributeValue {
  v: number
  who: Who
  /** The cupper's id: lets a guest copy find the reader's own dot. Never drawn. */
  by: string
}

/** One scored attribute of one lot, on the attribute's own scale. */
export interface AttributeRow {
  attribute: string
  scale: AttributeScaleType
  lo: number
  hi: number
  /** The table average, to the nearest quarter point. */
  mean: number | null
  /** Mean of the Wolthers cuppers, to the nearest quarter: the reference. */
  host: number | null
  /** The reader's own value, on a guest's copy. */
  me: number | null
  values: AttributeValue[]
}

const WHO_ORDER: Record<Who, number> = { host: 0, me: 1, cupper: 2 }

/**
 * The form's scored attributes (yes/no ones like clean cup are left out) with
 * every cupper's value. `stats` is SampleStats.attributes.
 */
export function attributeRows(
  form: Pick<CalibrationForm, 'attributes'>,
  stats: { attribute: string; mean: number | null; host: number | null; values: { by: string; v: number }[] }[],
  hostIds: ReadonlySet<string>,
  meId: string | null,
): AttributeRow[] {
  const byName = new Map(stats.map((s) => [s.attribute, s] as const))
  return form.attributes
    .filter((a) => a.scale.type !== 'boolean')
    .map((a) => {
      const st = byName.get(a.attribute)
      const vals = scaleValues(a.scale)
      const values: AttributeValue[] = (st?.values ?? []).map(({ by, v }) => ({
        v,
        by,
        who: hostIds.has(by) ? 'host' : by === meId ? 'me' : 'cupper',
      }))
      return {
        attribute: a.attribute,
        scale: a.scale,
        lo: vals[0] ?? 0,
        hi: vals[vals.length - 1] ?? 1,
        mean: quarter(st?.mean),
        host: quarter(st?.host),
        me: values.find((x) => x.who === 'me')?.v ?? null,
        values,
      }
    })
}

/** The same rows read by someone else: their own dots turn blue. Hosts stay the reference. */
export function withReader(rows: AttributeRow[], meId: string | null): AttributeRow[] {
  return rows.map((r) => {
    const values = r.values.map((x) => ({ ...x, who: x.who === 'host' ? x.who : meId !== null && x.by === meId ? ('me' as const) : ('cupper' as const) }))
    return { ...r, values, me: values.find((x) => x.who === 'me')?.v ?? null }
  })
}

/** Where `v` sits on the row's scale, 0 at the low end and 1 at the high. */
export function scalePos(row: Pick<AttributeRow, 'lo' | 'hi'>, v: number): number {
  return Math.min(1, Math.max(0, (v - row.lo) / (row.hi - row.lo || 1)))
}

export interface PlacedDot {
  /** 0..1 along the strip. */
  x: number
  /** 0 on the track, counting up. */
  level: number
  who: Who
  v: number
}

/**
 * The dots of one strip. Equal or close values stack upwards instead of
 * hiding each other: a dot takes the lowest level where no dot within
 * `width` (a dot's width as a share of the strip) already sits. At each value
 * the reference goes first, then you, then the table.
 */
export function stackDots(row: Pick<AttributeRow, 'lo' | 'hi' | 'values'>, width: number): PlacedDot[] {
  const sorted = [...row.values].sort((a, b) => a.v - b.v || WHO_ORDER[a.who] - WHO_ORDER[b.who] || a.by.localeCompare(b.by))
  const placed: PlacedDot[] = []
  for (const d of sorted) {
    const x = scalePos(row, d.v)
    let level = 0
    while (placed.some((p) => p.level === level && Math.abs(p.x - x) < width - 1e-9)) level += 1
    placed.push({ x, level, who: d.who, v: d.v })
  }
  return placed
}

/** The tallest stack among the rows, so every strip of a lot can share one height. */
export function stackLevels(rows: AttributeRow[], width: number): number {
  return rows.reduce((m, r) => Math.max(m, ...stackDots(r, width).map((d) => d.level + 1)), 1)
}

/** The scale word nearest to `v` on a wording scale; null on a numeric one. */
export function scaleWord(scale: AttributeScaleType, v: number | null | undefined): string | null {
  if (scale.type !== 'wording' || typeof v !== 'number') return null
  return [...scale.options].sort((x, y) => Math.abs(x.value - v) - Math.abs(y.value - v))[0]?.label ?? null
}

/** The words or numbers at the two ends of a strip. */
export function scaleEnds(row: Pick<AttributeRow, 'scale' | 'lo' | 'hi'>): [string | number, string | number] {
  return [scaleWord(row.scale, row.lo) ?? row.lo, scaleWord(row.scale, row.hi) ?? row.hi]
}

/**
 * A radar point: axis `k` of `n`, the first straight up and the rest
 * clockwise, `r01` out of radius `R` from (cx, cy).
 */
export function radarXY(k: number, n: number, r01: number, R: number, cx: number, cy: number): [number, number] {
  const a = -Math.PI / 2 + (2 * Math.PI * k) / n
  return [cx + Math.cos(a) * R * r01, cy + Math.sin(a) * R * r01]
}

/** A closed polygon through each row's value of `pick`; null when any row has none. */
export function radarPath(rows: AttributeRow[], pick: (r: AttributeRow) => number | null, R: number, cx: number, cy: number): string | null {
  const pts: string[] = []
  for (let k = 0; k < rows.length; k++) {
    const v = pick(rows[k])
    if (v === null) return null
    const [x, y] = radarXY(k, rows.length, scalePos(rows[k], v), R, cx, cy)
    pts.push(`${k ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  return pts.length ? `${pts.join(' ')} Z` : null
}

/** Rings and spokes of the radar grid. */
export function radarGrid(n: number, R: number, cx: number, cy: number, rings = [0.25, 0.5, 0.75, 1]): { rings: string[]; spokes: [number, number][] } {
  return {
    rings: rings.map((f) => Array.from({ length: n }, (_, k) => radarXY(k, n, f, R, cx, cy)).map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') + ' Z'),
    spokes: Array.from({ length: n }, (_, k) => radarXY(k, n, 1, R, cx, cy)),
  }
}

/**
 * The rows the radar draws: those on the form's main scale. A radar mixing
 * scales misleads (SCA sweetness runs 0-10 while the rest run 6-10, so a 10
 * there spikes past every other axis); the odd ones still get their strip.
 */
export function radarRows(rows: AttributeRow[]): AttributeRow[] {
  const key = (r: AttributeRow) => `${r.scale.type}:${r.lo}:${r.hi}`
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1)
  const main = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  return rows.filter((r) => key(r) === main)
}

/** A radar needs three axes and a table average on each. */
export const canRadar = (rows: AttributeRow[]) => rows.length >= 3 && rows.every((r) => r.mean !== null)

/** The lowest and highest score given, or null before anyone scored. */
export function valueRange(row: Pick<AttributeRow, 'values'>): [number, number] | null {
  if (!row.values.length) return null
  const vs = row.values.map((x) => x.v)
  return [Math.min(...vs), Math.max(...vs)]
}

/**
 * How far a score sits from the Wolthers reference, in five steps: 0 within a
 * quarter point, 1 up to half a point, 2 beyond; negative below. The tint of
 * a cell in the shared attributes grid.
 */
export function deviationStep(v: number, ref: number | null): -2 | -1 | 0 | 1 | 2 {
  if (ref === null) return 0
  const d = Math.round((v - ref) * 1000) / 1000
  const a = Math.abs(d)
  if (a <= 0.25) return 0
  const n = a <= 0.5 ? 1 : 2
  return (d > 0 ? n : -n) as 1 | 2 | -1 | -2
}

/**
 * An attribute name over at most two lines, broken after its slash
 * ("Fragrance/" "Aroma"), so a narrow label never hyphenates mid-word.
 */
export function labelLines(label: string): string[] {
  const k = label.indexOf('/')
  if (k > 0 && label.length > 11) return [label.slice(0, k + 1), label.slice(k + 1)]
  // A long Chinese or Japanese name breaks in the middle, as kana and hanzi may ("アフター" "テイスト")
  if (k < 0 && label.length > 6 && /^[\u3000-\u9fff\uff00-\uffef]+$/.test(label)) {
    const half = Math.ceil(label.length / 2)
    return [label.slice(0, half), label.slice(half)]
  }
  return [label]
}
