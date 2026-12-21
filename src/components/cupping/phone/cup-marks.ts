import type { CalibrationDefect, CupDefect, CupLayout } from '@/lib/calibration/types'
import {
  classifyDefectAsTaint,
  type CuppingDefect,
  type DefectBuckets,
} from '@/lib/cupping/lab-card'
import type { TaintFaultDefect } from '@/types/taint-fault-configuration'

/** The intensities a defect can be marked at: the quality's own step, up to its own maximum. */
export function labIntensityChoices(defect: Pick<CalibrationDefect, 'increment' | 'max_intensity'>): number[] {
  const raw = defect.increment
  const step = typeof raw !== 'number' || !Number.isFinite(raw) ? 0.5 : raw <= 0 ? 1 : raw
  const max = Number.isFinite(defect.max_intensity) && defect.max_intensity > 0 ? defect.max_intensity : 10
  const out: number[] = []
  for (let i = 1; step * i <= max + 1e-9; i++) out.push(Math.round(step * i * 100) / 100)
  return out
}

/** The quality's defect list in the shape the cup grid works with. */
export function toCalibrationDefects(names: string[], configs: Map<string, TaintFaultDefect>): CalibrationDefect[] {
  const seen = new Set<string>()
  const out: CalibrationDefect[] = []
  for (const name of names) {
    if (seen.has(name)) continue
    seen.add(name)
    const cfg = configs.get(name)
    // A config with no taint range is always a fault, as classifyDefectAsTaint reads it.
    out.push(
      cfg
        ? { name, max_intensity: cfg.max_intensity ?? 10, increment: cfg.increment ?? 0.5, taint_range: cfg.taint_range ?? null }
        : { name, max_intensity: 10, increment: 0.5, taint_range: { min: 0, max: 3 } },
    )
  }
  return out
}

export interface PhoneDefects {
  marks: CupDefect[]
  passThrough: CuppingDefect[]
}

/**
 * Put the lab's defect entries on cups. An entry the cups can't show faithfully
 * passes through as the very same object.
 */
export function splitForPhone(defects: CuppingDefect[], offered: CalibrationDefect[], cups: number): PhoneDefects {
  const names = new Set(offered.map((d) => d.name))
  const occurrences = new Map<string, number>()
  for (const d of defects) occurrences.set(d.name, (occurrences.get(d.name) ?? 0) + 1)

  const taken = defects.filter(
    (d) =>
      names.has(d.name) &&
      occurrences.get(d.name) === 1 &&
      Number.isInteger(d.cups_affected) &&
      d.cups_affected >= 1 &&
      d.cups_affected <= cups,
  )

  const used = new Set<number>()
  const placed = new Map<CuppingDefect, number[]>()

  for (const d of taken) {
    const c = d.cups
    if (
      Array.isArray(c) &&
      c.length === d.cups_affected &&
      new Set(c).size === c.length &&
      c.every((n) => Number.isInteger(n) && n >= 1 && n <= cups && !used.has(n))
    ) {
      c.forEach((n) => used.add(n))
      placed.set(d, [...c])
    }
  }
  for (const d of taken) {
    if (placed.has(d)) continue
    const free: number[] = []
    for (let n = 1; n <= cups && free.length < d.cups_affected; n++) if (!used.has(n)) free.push(n)
    if (free.length < d.cups_affected) continue
    free.forEach((n) => used.add(n))
    placed.set(d, free)
  }

  const marks: CupDefect[] = []
  for (const [d, list] of placed) for (const cup of list) marks.push({ cup, defect: d.name, intensity: d.intensity })
  marks.sort((a, b) => a.cup - b.cup)
  return { marks, passThrough: defects.filter((d) => !placed.has(d)) }
}

/** The names the cup panel may offer: not the ones a pass-through entry already holds. */
export function gridDefects(offered: CalibrationDefect[], passThrough: CuppingDefect[]): CalibrationDefect[] {
  const held = new Set(passThrough.map((d) => d.name))
  return offered.filter((d) => !held.has(d.name))
}

/** One intensity per defect: the cup just changed or added sets it for every cup of that defect. */
export function oneIntensityPerDefect(prev: CupDefect[], next: CupDefect[]): CupDefect[] {
  const changed = next.find((m) => {
    const before = prev.find((p) => p.cup === m.cup)
    return !before || before.defect !== m.defect || before.intensity !== m.intensity
  })
  if (!changed) return next
  return next.map((m) => (m.defect === changed.defect ? { ...m, intensity: changed.intensity } : m))
}

/** One lab entry per defect name, followed by the pass-through entries untouched. */
export function fromPhone(
  marks: CupDefect[],
  passThrough: CuppingDefect[],
  configs: Map<string, TaintFaultDefect>,
): CuppingDefect[] {
  const groups = new Map<string, CupDefect[]>()
  for (const m of [...marks].sort((a, b) => a.cup - b.cup)) {
    const g = groups.get(m.defect)
    if (g) g.push(m)
    else groups.set(m.defect, [m])
  }
  const out: CuppingDefect[] = []
  for (const [name, group] of groups) {
    const intensity = group[0].intensity
    out.push({
      id: `phone:${name}`,
      name,
      cups_affected: group.length,
      intensity,
      is_taint: classifyDefectAsTaint(configs.get(name), intensity),
      cups: group.map((m) => m.cup),
    })
  }
  return [...out, ...passThrough]
}

/** What the score request carries: a loaded entry exactly as stored, a phone entry in full. */
export function phoneDefectBuckets(defects: CuppingDefect[]): DefectBuckets {
  const buckets: DefectBuckets = { taints: [], faults: [] }
  for (const d of defects) {
    const item: unknown =
      d.saved !== undefined
        ? d.saved
        : {
            name: d.name,
            cups_affected: d.cups_affected,
            intensity: d.intensity,
            is_taint: d.is_taint,
            ...(d.cups ? { cups: d.cups } : {}),
          }
    ;(d.is_taint ? buckets.taints : buckets.faults).push(item)
  }
  return buckets
}

export function phoneCupLayout(cups: number): CupLayout {
  return cups <= 12 ? 'row' : 'two_rows'
}
