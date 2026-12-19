import { flightOf } from './flights'
import { markKind, totalRange } from './forms'
import type { CalibrationForm, CupDefect, DefectKind, ScoreRow } from './types'

/**
 * Everything the results screens draw, worked out from the raw scores.
 * Pure: the same function feeds the staff presentation and the guests' phones.
 */

export interface ResultsInput {
  form: CalibrationForm
  cups: number
  /** `flight` splits the ranking: a flight's lots are ranked among themselves. */
  samples: { id: string; position: number; flight?: number | null }[]
  participants: { id: string; company: string | null; is_host: boolean; preference_order: string[] }[]
  scores: ScoreRow[]
}

export interface CupTally {
  cup: number
  /** Participants who marked a defect on this cup. */
  flagged: number
  /** Per defect named on the cup: every cupper's intensity, lowest first, and who gave each (ids, in the same order). */
  defects: { defect: string; count: number; intensities: number[]; by: string[]; mean_intensity: number; taint: number; fault: number }[]
}

export interface SampleStats {
  sample_id: string
  /** Participants with a total for this lot. */
  n: number
  mean: number | null
  median: number | null
  sd: number | null
  min: number | null
  max: number | null
  /** Mean of the Wolthers (host) cuppers: the reference. */
  host_mean: number | null
  totals: { participant_id: string; total: number }[]
  /** Per attribute: the table, the reference, and every cupper's value (ids only, lowest first). */
  attributes: { attribute: string; mean: number | null; sd: number | null; host: number | null; n: number; values: { by: string; v: number }[] }[]
  cups: CupTally[]
  /** Participants who scored this lot at all (any attribute, defect or descriptor). */
  scored_by: number
  /** Per defect over all cups: distinct cups marked, participants who marked it, mean intensity. */
  defects: { defect: string; cups: number; participants: number; mean_intensity: number; kind: DefectKind }[]
  /** Flavors named on this lot: `count` cuppers, `by` their ids. */
  descriptors: { key: string; path: string[]; count: number; by: string[] }[]
  families: { family: string; count: number }[]
  by_company: { company: string; n: number; mean: number | null }[]
  preference: { points: number; mean_rank: number | null; first_votes: number }
}

/**
 * How far a cupper sat from the table, attribute by attribute: on every lot,
 * each attribute they scored against the mean of the others on it, in points
 * of the attribute's scale. Totals would let a high acidity and a low body
 * cancel out; attributes don't.
 */
export interface ParticipantStats {
  participant_id: string
  /** Lots with a total. */
  scored: number
  /** Mean |own score - mean of the others| per attribute, over every lot: lower is closer to the table. */
  mean_abs_dev: number | null
  /** Mean (own score - mean of the others) per attribute: above 0 scores higher than the table. */
  bias: number | null
  /** Mean |own score - Wolthers reference| per attribute, when there is a reference and this is not a host. */
  host_abs_dev: number | null
  /** The same per attribute, in the form's order: where this cupper is furthest from the table. */
  attributes: { attribute: string; mean_abs_dev: number | null; bias: number | null }[]
  cups_flagged: number
}

export interface Results {
  total_range: { min: number; max: number }
  samples: SampleStats[]
  participants: ParticipantStats[]
  /** Lots by preference, most preferred first. */
  ranking: { sample_id: string; flight: number; points: number; mean_rank: number | null; first_votes: number }[]
  voters: number
  /** Per flight, in order: how many ranked its lots. One entry when the session has one flight. */
  flights: { flight: number; voters: number }[]
  /** Descriptors across every lot. */
  descriptors: { key: string; path: string[]; count: number }[]
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function mean(xs: number[]): number | null {
  if (xs.length === 0) return null
  return r2(xs.reduce((s, x) => s + x, 0) / xs.length)
}

/**
 * A grade as it is shown: to the nearest quarter point, the way a cupper
 * scores. Averages and the reference are kept exact for the calibration
 * measures and rounded only where a grade is read.
 */
export function quarter(v: number | null | undefined): number | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null
  return Math.round(v * 4) / 4
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return r2(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2)
}

/** Sample standard deviation; null under two values. */
export function sd(xs: number[]): number | null {
  if (xs.length < 2) return null
  const m = xs.reduce((s, x) => s + x, 0) / xs.length
  const v = xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)
  return r2(Math.sqrt(v))
}

function countBy<T>(items: T[], key: (t: T) => string): Map<string, number> {
  const m = new Map<string, number>()
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + 1)
  return m
}

const hasAnything = (s: ScoreRow) =>
  Object.values(s.attributes).some((v) => typeof v === 'number') || s.cup_defects.length > 0 || s.descriptors.length > 0 || !!s.notes || !!s.cooled_notes

/**
 * Borda points: a voter who ranks lots gives N points to the first, N-1 to the
 * second, and so on (N = lots on the table); unranked lots get 0.
 */
export function preferencePoints(
  sampleIds: string[],
  orders: string[][],
): Map<string, { points: number; ranks: number[]; first_votes: number }> {
  const n = sampleIds.length
  const valid = new Set(sampleIds)
  const out = new Map(sampleIds.map((id) => [id, { points: 0, ranks: [] as number[], first_votes: 0 }]))
  for (const order of orders) {
    const seen = new Set<string>()
    let rank = 0
    for (const id of order) {
      if (!valid.has(id) || seen.has(id)) continue
      seen.add(id)
      rank += 1
      const e = out.get(id)!
      e.points += n - rank + 1
      e.ranks.push(rank)
      if (rank === 1) e.first_votes += 1
    }
  }
  return out
}

export function buildResults(input: ResultsInput): Results {
  const { form, cups } = input
  const active = new Set(input.participants.map((p) => p.id))
  const hosts = new Set(input.participants.filter((p) => p.is_host).map((p) => p.id))
  const companyOf = new Map(input.participants.map((p) => [p.id, p.company?.trim() || null] as const))
  const scores = input.scores.filter((s) => active.has(s.participant_id))
  const bySample = new Map<string, ScoreRow[]>()
  for (const s of scores) {
    const list = bySample.get(s.sample_id) ?? []
    list.push(s)
    bySample.set(s.sample_id, list)
  }
  const defectDef = new Map(form.defects.map((d) => [d.name, d] as const))

  const voterOrders = input.participants.map((p) => p.preference_order).filter((o) => o.length > 0)
  // Each flight ranked on its own: a voter's order kept to the flight's lots.
  const flightIds = new Map<number, string[]>()
  for (const s of input.samples) {
    const f = flightOf(s)
    flightIds.set(f, [...(flightIds.get(f) ?? []), s.id])
  }
  const flightNo = new Map(input.samples.map((s) => [s.id, flightOf(s)] as const))
  const prefs = new Map<string, { points: number; ranks: number[]; first_votes: number }>()
  const flights = [...flightIds.keys()].sort((a, b) => a - b).map((flight) => {
    const ids = flightIds.get(flight)!
    for (const [id, p] of preferencePoints(ids, voterOrders)) prefs.set(id, p)
    const set = new Set(ids)
    return { flight, voters: voterOrders.filter((o) => o.some((id) => set.has(id))).length }
  })

  const allDescriptors: ScoreRow['descriptors'] = []

  const samples: SampleStats[] = [...input.samples]
    .sort((a, b) => a.position - b.position)
    .map((sample) => {
      const rows = bySample.get(sample.id) ?? []
      const withTotal = rows.filter((r) => typeof r.total === 'number') as (ScoreRow & { total: number })[]
      const totals = withTotal.map((r) => r.total)
      const hostTotals = withTotal.filter((r) => hosts.has(r.participant_id)).map((r) => r.total)

      const attributes = form.attributes.map((a) => {
        const values = rows
          .flatMap((r) => {
            const v = r.attributes[a.attribute]
            return typeof v === 'number' ? [{ by: r.participant_id, v }] : []
          })
          .sort((x, y) => x.v - y.v || x.by.localeCompare(y.by))
        const vals = values.map((x) => x.v)
        const hostVals = values.filter((x) => hosts.has(x.by)).map((x) => x.v)
        return { attribute: a.attribute, mean: mean(vals), sd: sd(vals), host: mean(hostVals), n: vals.length, values }
      })

      const cupTallies: CupTally[] = Array.from({ length: cups }, (_, i) => {
        const cup = i + 1
        const marks = rows.flatMap((r) => r.cup_defects.filter((d) => d.cup === cup).map((d) => ({ ...d, by: r.participant_id })))
        const byDefect = new Map<string, (CupDefect & { by: string })[]>()
        for (const m of marks) byDefect.set(m.defect, [...(byDefect.get(m.defect) ?? []), m])
        return {
          cup,
          flagged: marks.length,
          defects: [...byDefect.entries()]
            .map(([defect, ms]) => {
              const intensities = ms.map((m) => m.intensity)
              const taint = ms.filter((m) => markKind(defectDef.get(defect), m) === 'taint').length
              const sorted = [...ms].sort((a, b) => a.intensity - b.intensity || a.by.localeCompare(b.by))
              return {
                defect,
                count: ms.length,
                intensities: sorted.map((m) => m.intensity),
                by: sorted.map((m) => m.by),
                mean_intensity: mean(intensities) ?? 0,
                taint,
                fault: ms.length - taint,
              }
            })
            .sort((a, b) => b.count - a.count || a.defect.localeCompare(b.defect)),
        }
      })

      const defectAgg = new Map<string, { cups: Set<number>; participants: Set<string>; intensities: number[]; faults: number }>()
      for (const r of rows) {
        for (const d of r.cup_defects) {
          const e = defectAgg.get(d.defect) ?? { cups: new Set<number>(), participants: new Set<string>(), intensities: [], faults: 0 }
          e.cups.add(d.cup)
          e.participants.add(r.participant_id)
          e.intensities.push(d.intensity)
          if (markKind(defectDef.get(d.defect), d) === 'fault') e.faults++
          defectAgg.set(d.defect, e)
        }
      }

      const descriptors = rows.flatMap((r) => r.descriptors)
      allDescriptors.push(...descriptors)

      const companies = new Map<string, number[]>()
      for (const r of withTotal) {
        const c = companyOf.get(r.participant_id)
        if (!c) continue
        companies.set(c, [...(companies.get(c) ?? []), r.total])
      }

      const pref = prefs.get(sample.id)!
      return {
        sample_id: sample.id,
        n: totals.length,
        mean: mean(totals),
        median: median(totals),
        sd: sd(totals),
        min: totals.length ? Math.min(...totals) : null,
        max: totals.length ? Math.max(...totals) : null,
        host_mean: mean(hostTotals),
        totals: withTotal.map((r) => ({ participant_id: r.participant_id, total: r.total })),
        attributes,
        cups: cupTallies,
        scored_by: rows.filter(hasAnything).length,
        defects: [...defectAgg.entries()]
          .map(([defect, e]) => ({
            defect,
            cups: e.cups.size,
            participants: e.participants.size,
            mean_intensity: mean(e.intensities) ?? 0,
            // What most cuppers called it; a tie is a fault.
            kind: (e.faults * 2 >= e.intensities.length ? 'fault' : 'taint') as DefectKind,
          }))
          .sort((a, b) => b.participants - a.participants || b.cups - a.cups || a.defect.localeCompare(b.defect)),
        descriptors: tallyByCupper(rows),
        families: [...countBy(descriptors, (p) => p[0]).entries()].map(([family, count]) => ({ family, count })).sort((a, b) => b.count - a.count),
        by_company: [...companies.entries()].map(([company, xs]) => ({ company, n: xs.length, mean: mean(xs) })).sort((a, b) => a.company.localeCompare(b.company)),
        preference: { points: pref.points, mean_rank: mean(pref.ranks), first_votes: pref.first_votes },
      }
    })

  // Yes / no attributes (clean cup and the like) have no distance to speak of.
  const scaled = new Set(form.attributes.filter((a) => a.scale.type !== 'boolean').map((a) => a.attribute))
  const participants: ParticipantStats[] = input.participants.map((p) => {
    const devs = new Map<string, number[]>()
    const hostDevs: number[] = []
    let scored = 0
    let flagged = 0
    for (const s of samples) {
      flagged += (bySample.get(s.sample_id) ?? []).filter((r) => r.participant_id === p.id).reduce((n, r) => n + r.cup_defects.length, 0)
      if (s.totals.some((t) => t.participant_id === p.id)) scored += 1
      for (const a of s.attributes) {
        if (!scaled.has(a.attribute)) continue
        const own = a.values.find((x) => x.by === p.id)
        if (!own) continue
        const others = a.values.filter((x) => x.by !== p.id).map((x) => x.v)
        if (others.length > 0) devs.set(a.attribute, [...(devs.get(a.attribute) ?? []), own.v - others.reduce((x, y) => x + y, 0) / others.length])
        const ref = a.values.filter((x) => hosts.has(x.by)).map((x) => x.v)
        if (!p.is_host && ref.length > 0) hostDevs.push(Math.abs(own.v - ref.reduce((x, y) => x + y, 0) / ref.length))
      }
    }
    const all = [...devs.values()].flat()
    return {
      participant_id: p.id,
      scored,
      mean_abs_dev: mean(all.map(Math.abs)),
      bias: mean(all),
      host_abs_dev: mean(hostDevs),
      attributes: form.attributes
        .filter((a) => devs.has(a.attribute))
        .map((a) => ({ attribute: a.attribute, mean_abs_dev: mean(devs.get(a.attribute)!.map(Math.abs)), bias: mean(devs.get(a.attribute)!) })),
      cups_flagged: flagged,
    }
  })

  const ranking = samples
    .map((s) => ({ sample_id: s.sample_id, flight: flightNo.get(s.sample_id) ?? 1, ...s.preference }))
    .sort((a, b) => a.flight - b.flight || b.points - a.points || b.first_votes - a.first_votes || (a.mean_rank ?? 99) - (b.mean_rank ?? 99))

  return {
    total_range: totalRange(form),
    samples,
    participants,
    ranking,
    voters: voterOrders.length,
    flights: flights.length ? flights : [{ flight: 1, voters: 0 }],
    descriptors: tallyDescriptors(allDescriptors),
  }
}

/** A lot's flavors with the cuppers who named each, counting a cupper once per flavor. */
export function tallyByCupper(rows: Pick<ScoreRow, 'participant_id' | 'descriptors'>[]): { key: string; path: string[]; count: number; by: string[] }[] {
  const m = new Map<string, { path: string[]; by: Set<string> }>()
  for (const r of rows) {
    for (const p of r.descriptors) {
      const key = p.join('>')
      const e = m.get(key) ?? { path: p, by: new Set<string>() }
      e.by.add(r.participant_id)
      m.set(key, e)
    }
  }
  return [...m.entries()]
    .map(([key, e]) => ({ key, path: e.path, count: e.by.size, by: [...e.by] }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}

export function tallyDescriptors(paths: string[][]): { key: string; path: string[]; count: number }[] {
  const m = new Map<string, { path: string[]; count: number }>()
  for (const p of paths) {
    const key = p.join('>')
    const e = m.get(key) ?? { path: p, count: 0 }
    e.count += 1
    m.set(key, e)
  }
  return [...m.entries()].map(([key, e]) => ({ key, path: e.path, count: e.count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}
