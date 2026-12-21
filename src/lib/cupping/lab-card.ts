import type { TaintFaultDefect } from '@/types/taint-fault-configuration'
import type { AttributeWithScale } from '@/types/cupping-templates'
import { validateScoreAgainstRule, type AttributeValidationRule } from '@/types/attribute-scales'
import type { CupperSensory } from '@/lib/sensory'

export interface CuppingAttribute {
  attribute: string
  value: number | null
}

export interface CuppingDefect {
  id: string
  name: string
  cups_affected: number
  intensity: number
  is_taint: boolean
  /** 1-based cups the phone placed it on, kept from the saved entry. */
  cups?: number[]
  /** The entry exactly as stored (object or bare-name string). Only on loaded entries, until edited. */
  saved?: unknown
}

export interface CuppingData {
  sample_id: string
  attributes: CuppingAttribute[]
  defects: CuppingDefect[]
}

export interface DefectBuckets {
  taints: unknown[]
  faults: unknown[]
}

export interface CuppingScoreBody {
  attributes: CuppingAttribute[]
  flavor_descriptor: string | null
  defects: DefectBuckets
  cupping_comments?: string | null
  sensory?: CupperSensory
}

/**
 * Classify a defect as taint (true) or fault (false) at the given intensity.
 *
 * Honors the per-defect spec:
 *   - taint_range === null  → ALWAYS a fault (e.g. Phenol/rio, Hard/riado);
 *     a config without one reads the same
 *   - intensity in taint_range → taint
 *   - otherwise → fault
 *
 * Falls back to the legacy `intensity <= 3` heuristic only when no config
 * is available (e.g. defect not in the active template).
 */
export function classifyDefectAsTaint(
  config: TaintFaultDefect | undefined,
  intensity: number
): boolean {
  if (!config) return intensity <= 3
  if (!config.taint_range) return false
  return intensity >= config.taint_range.min && intensity <= config.taint_range.max
}

function validCups(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined
  if (!value.every((n) => Number.isInteger(n) && n >= 1)) return undefined
  if (new Set(value).size !== value.length) return undefined
  return value as number[]
}

/** Read a saved `defects` value ({ taints, faults }) into card entries, keeping the stored entry. */
export function parseSavedDefects(saved: unknown): CuppingDefect[] {
  const out: CuppingDefect[] = []
  if (!saved || typeof saved !== 'object') return out
  const buckets = saved as { taints?: unknown; faults?: unknown }
  const walk = (list: unknown, isTaint: boolean) => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (item === null || item === undefined) continue
      const id = `${Date.now()}-${Math.random()}`
      if (typeof item === 'string') {
        out.push({ id, name: item, cups_affected: 0, intensity: 1, is_taint: isTaint, saved: item })
        continue
      }
      const o = item as Record<string, unknown>
      const entry: CuppingDefect = {
        id,
        name: String(o.name ?? ''),
        cups_affected: Number(o.cups_affected) || 0,
        intensity: Number(o.intensity) || 1,
        is_taint: isTaint,
        saved: item,
      }
      const cups = validCups(o.cups)
      if (cups) entry.cups = cups
      out.push(entry)
    }
  }
  walk(buckets.taints, true)
  walk(buckets.faults, false)
  return out
}

/** The computer's defect body: today's entries split by kind, without the saved copy. */
export function computerDefectBuckets(defects: CuppingDefect[]): DefectBuckets {
  const strip = (d: CuppingDefect) => {
    const { saved: _saved, ...rest } = d
    return rest
  }
  return {
    taints: defects.filter((d) => d.is_taint).map(strip),
    faults: defects.filter((d) => !d.is_taint).map(strip),
  }
}

export function buildScoreBody(input: {
  attributes: CuppingAttribute[]
  flavorDescriptor?: string | null
  defects: DefectBuckets
  /** undefined: leave the lot's comment alone (key omitted). */
  comments?: string | null
  sensory?: CupperSensory
}): CuppingScoreBody {
  return {
    attributes: input.attributes,
    flavor_descriptor: input.flavorDescriptor || null,
    defects: input.defects,
    ...(input.comments !== undefined ? { cupping_comments: input.comments || null } : {}),
    ...(input.sensory ? { sensory: input.sensory } : {}),
  }
}

export function specHint(rule: AttributeValidationRule | null | undefined): string | null {
  if (!rule) return null
  return rule.type === 'minimum' ? `Spec ≥${rule.min_value}` : `Spec ${rule.min_value}-${rule.max_value}`
}

export const FLAVOR_DESCRIPTORS: readonly string[] = [
  'Strong Rio', 'Rio', 'Rioy/Rio', 'Rioy', 'Hardish', 'Hard', 'Softish', 'Soft', 'S. Soft', 'Special',
]

export function isFlavorAttribute(name: string): boolean {
  const n = name.toLowerCase()
  return n === 'flavor' || n === 'flavor/bebida'
}

export function attributeOutOfSpec(attribute: AttributeWithScale, value: number | null): boolean {
  return value !== null && !!attribute.validation_rule && !validateScoreAgainstRule(value, attribute.validation_rule).valid
}

export function isCardFinished(attributes: AttributeWithScale[], values: CuppingAttribute[]): boolean {
  return (
    attributes.length > 0 &&
    attributes.every((a) => {
      const v = values.find((x) => x.attribute === a.attribute)?.value
      return v !== null && v !== undefined
    })
  )
}
