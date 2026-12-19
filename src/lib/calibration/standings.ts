import type { ParticipantStats, Results } from './stats'

/**
 * How the table did as a whole, for the close of the TV report and the PDF:
 * every lot's totals (a dot a cupper, the table's average, the reference)
 * and how far each cupper sat from the others, attribute by attribute.
 * Ids only; names come from the report's people, so a guest's copy of a
 * personal calibration shows companies, never names.
 */

/** One lot's totals: every cupper's, the table's and the Wolthers reference's. */
export interface StandingLot {
  sample_id: string
  values: { by: string; v: number }[]
  mean: number | null
  sd: number | null
  min: number | null
  max: number | null
  /** The Wolthers reference's total, when a reference cupped the lot. */
  ref: number | null
}

export interface Standings {
  /** The form's lowest and highest possible total. */
  total_range: { min: number; max: number }
  lots: StandingLot[]
  cuppers: ParticipantStats[]
}

export function standingsOf(results: Results): Standings {
  return {
    total_range: results.total_range,
    lots: results.samples.map((s) => ({
      sample_id: s.sample_id,
      values: s.totals.map((t) => ({ by: t.participant_id, v: t.total })),
      mean: s.mean,
      sd: s.sd,
      min: s.min,
      max: s.max,
      ref: s.host_mean,
    })),
    cuppers: results.participants,
  }
}

/** The cuppers to list, closest to the table first: only those who scored. */
export function cupperRows<P extends { id: string }>(people: P[], cuppers: ParticipantStats[]): { p: P; s: ParticipantStats }[] {
  const byId = new Map(cuppers.map((c) => [c.participant_id, c] as const))
  return people
    .map((p) => ({ p, s: byId.get(p.id)! }))
    .filter((r) => r.s && r.s.scored > 0)
    .sort((a, b) => (a.s.mean_abs_dev ?? 99) - (b.s.mean_abs_dev ?? 99))
}

/** Some lot has a total: the strip has dots to draw. */
export const hasTotals = (st: Standings | undefined): st is Standings => !!st && st.lots.some((l) => l.values.length > 0)

/**
 * With names off, each cupper is their company, with a letter when the
 * company sat more than one (Goodme · A, Goodme · B), in the order given.
 */
export function cupperLetters(people: { id: string; company: string | null }[]): Map<string, string | null> {
  const key = (c: string | null) => (c ?? '').trim().toLowerCase()
  const size = new Map<string, number>()
  for (const p of people) size.set(key(p.company), (size.get(key(p.company)) ?? 0) + 1)
  const seen = new Map<string, number>()
  const out = new Map<string, string | null>()
  for (const p of people) {
    const k = key(p.company)
    const n = seen.get(k) ?? 0
    seen.set(k, n + 1)
    out.set(p.id, (size.get(k) ?? 0) > 1 ? letter(n) : null)
  }
  return out
}

/** A, B ... Z, then AA, AB. */
function letter(n: number): string {
  return n < 26 ? String.fromCharCode(65 + n) : letter(Math.floor(n / 26) - 1) + letter(n % 26)
}

/** The scale to draw: the values with a little room, kept to the form's range. */
export function niceDomain(values: number[], fallback: { min: number; max: number }): [number, number] {
  if (!values.length) return [fallback.min, fallback.max]
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  const pad = Math.max(0.5, (hi - lo) * 0.12)
  lo = Math.max(fallback.min, Math.floor(lo - pad))
  hi = Math.min(fallback.max, Math.ceil(hi + pad))
  if (hi <= lo) hi = lo + 1
  return [lo, hi]
}

/** Round steps across the scale: 1, 2, 2.5 or 5 of a power of ten. */
export function ticks([lo, hi]: [number, number], count = 5): number[] {
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

/** The attribute a cupper is furthest from the table on, in one direction; none within a quarter point. */
export function furthestOn(p: ParticipantStats): { attribute: string; bias: number } | null {
  const top = [...p.attributes].sort((a, b) => Math.abs(b.bias ?? 0) - Math.abs(a.bias ?? 0))[0]
  return top && Math.abs(top.bias ?? 0) > 0.25 ? { attribute: top.attribute, bias: top.bias ?? 0 } : null
}

/** +0.14, −0.25: a sign always, a real minus. */
export const signed = (n: number, fmt: (n: number) => string): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`
