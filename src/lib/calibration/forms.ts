import { CUPPING_ATTRIBUTE_TEMPLATES, type AttributeWithScale } from '@/types/cupping-templates'
import { getScaleValidValues, scoreStep, type AttributeScaleType } from '@/types/attribute-scales'
import {
  BRAZIL_TRADITIONAL_TAINTS_FAULTS,
  SCA_STANDARD_TAINTS_FAULTS,
  type TaintFaultDefect,
} from '@/types/taint-fault-configuration'
import { sanitizePicks } from '@/lib/sensory/picks'
import {
  DESCRIPTOR_CAP,
  NOTES_MAX,
  type CalibrationDefect,
  type CalibrationForm,
  type CupDefect,
  type ScoreInput,
} from './types'

const round2 = (n: number) => Math.round(n * 100) / 100
const round4 = (n: number) => Math.round(n * 10000) / 10000

function toCalibrationDefect(d: Pick<TaintFaultDefect, 'name' | 'max_intensity' | 'increment' | 'taint_range'>): CalibrationDefect {
  const max = Number.isFinite(d.max_intensity) && d.max_intensity > 0 ? d.max_intensity : 5
  return {
    name: String(d.name).trim(),
    max_intensity: max,
    increment: Number.isFinite(d.increment) && d.increment > 0 ? d.increment : 1,
    taint_range: d.taint_range && Number.isFinite(d.taint_range.min) && Number.isFinite(d.taint_range.max) ? { min: d.taint_range.min, max: d.taint_range.max } : null,
  }
}

const SCA_DEFECTS: CalibrationDefect[] = SCA_STANDARD_TAINTS_FAULTS.configuration.defects.map(toCalibrationDefect)
const BRAZIL_DEFECTS: CalibrationDefect[] = BRAZIL_TRADITIONAL_TAINTS_FAULTS.configuration.defects.map(toCalibrationDefect)

/** Default cup defects for a built-in form: the Brazilian list for the Brazilian forms, SCA otherwise. */
function defaultDefectsFor(templateId: string): CalibrationDefect[] {
  return templateId.startsWith('brazil') ? BRAZIL_DEFECTS : SCA_DEFECTS
}

export interface FormOption {
  source: CalibrationForm['source']
  source_id: string
  name: string
  description: string | null
  attribute_count: number
  defect_count: number
}

/** Every built-in cupping form, ready to freeze into a session. */
export function builtinForms(): CalibrationForm[] {
  return CUPPING_ATTRIBUTE_TEMPLATES.map((t) => ({
    source: 'builtin' as const,
    source_id: t.id,
    name: t.name,
    attributes: t.attributes.map((a) => ({ attribute: a.attribute, scale: a.scale })),
    defects: defaultDefectsFor(t.id),
  }))
}

export function builtinForm(id: string): CalibrationForm | null {
  return builtinForms().find((f) => f.source_id === id) ?? null
}

function isScale(raw: unknown): raw is AttributeScaleType {
  if (!raw || typeof raw !== 'object') return false
  const s = raw as Record<string, unknown>
  if (s.type === 'numeric') {
    return [s.min, s.max, s.increment].every((n) => typeof n === 'number' && Number.isFinite(n)) && (s.increment as number) > 0 && (s.max as number) > (s.min as number)
  }
  if (s.type === 'wording') {
    return Array.isArray(s.options) && s.options.length > 0 && s.options.every((o) => o && typeof o === 'object' && typeof (o as any).label === 'string' && typeof (o as any).value === 'number')
  }
  return s.type === 'boolean'
}

/**
 * A quality template's cupping form, read the way the cupping page reads it:
 * custom_parameters first, then the template's parameters; cupping_attributes
 * for the attributes; the first defects list found for the cup defects.
 * Returns null when the template has no usable attributes.
 */
export function formFromQualityTemplate(row: {
  id: string
  name: string
  parameters?: any
  custom_parameters?: any
}): CalibrationForm | null {
  const custom = row.custom_parameters ?? null
  const params = row.parameters ?? null
  const rawAttrs = custom?.cupping_attributes ?? params?.cupping_attributes
  if (!Array.isArray(rawAttrs)) return null
  const attributes: AttributeWithScale[] = rawAttrs
    .filter((a: any) => a && typeof a.attribute === 'string' && a.attribute.trim() && isScale(a.scale))
    .map((a: any) => ({ attribute: a.attribute.trim(), scale: a.scale }))
  if (attributes.length === 0) return null

  const rawDefects =
    custom?.taint_fault_configuration?.defects ?? custom?.defects ?? custom?.cupping_defects ??
    params?.taint_fault_configuration?.defects ?? params?.defects ?? params?.cupping_defects
  let defects: CalibrationDefect[] = []
  if (Array.isArray(rawDefects)) {
    defects = rawDefects
      .filter((d: any) => (typeof d === 'string' && d.trim()) || (d && typeof d.name === 'string' && d.name.trim() && d.active !== false))
      .map((d: any) => (typeof d === 'string' ? toCalibrationDefect({ name: d, max_intensity: 5, increment: 1, taint_range: { min: 0, max: 2 } }) : toCalibrationDefect(d)))
  }
  if (defects.length === 0) defects = SCA_DEFECTS

  return { source: 'quality_template', source_id: row.id, name: row.name, attributes, defects: dedupeDefects(defects) }
}

function dedupeDefects(list: CalibrationDefect[]): CalibrationDefect[] {
  const seen = new Set<string>()
  return list.filter((d) => {
    const k = d.name.toLowerCase()
    if (!d.name || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** Is a stored form well-formed enough to cup with? Used when reading the session's jsonb back. */
export function parseForm(raw: unknown): CalibrationForm | null {
  if (!raw || typeof raw !== 'object') return null
  const f = raw as Record<string, any>
  if (!Array.isArray(f.attributes) || !Array.isArray(f.defects)) return null
  const attributes = f.attributes.filter((a: any) => a && typeof a.attribute === 'string' && isScale(a.scale))
  if (attributes.length === 0) return null
  return {
    source: f.source === 'quality_template' ? 'quality_template' : 'builtin',
    source_id: String(f.source_id ?? ''),
    name: String(f.name ?? ''),
    attributes,
    defects: dedupeDefects(f.defects.filter((d: any) => d && typeof d.name === 'string').map(toCalibrationDefect)),
  }
}

/**
 * The values a cupper can pick for an attribute, low to high: every step
 * from the lowest to the highest value of the scale, with the scale's own
 * values (a word scale's words) kept even when they fall between steps.
 */
export function scaleValues(scale: AttributeScaleType): number[] {
  const own = getScaleValidValues(scale)
  const step = scoreStep(scale)
  if (step === null || own.length === 0) return [...own].sort((a, b) => a - b)
  const lo = Math.min(...own)
  const hi = Math.max(...own)
  const out = new Set(own.map(round4))
  for (let k = 0; lo + k * step <= hi + 1e-9; k++) out.add(round4(lo + k * step))
  return [...out].sort((a, b) => a - b)
}

/** The pickable value nearest to `v`: typed numbers land on the scale, clamped to its ends. */
export function snapScore(scale: AttributeScaleType, v: number): number {
  const values = scaleValues(scale)
  return values.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) - 1e-9 ? x : best), values[0])
}

/** Does this attribute count toward the total? Boolean attributes (clean cup, uniformity) do not. */
export const countsTowardTotal = (a: AttributeWithScale) => a.scale.type !== 'boolean'

/** Lowest and highest total the form allows. */
export function totalRange(form: CalibrationForm): { min: number; max: number } {
  let min = 0
  let max = 0
  for (const a of form.attributes) {
    if (!countsTowardTotal(a)) continue
    const v = scaleValues(a.scale)
    min += v[0]
    max += v[v.length - 1]
  }
  return { min: round2(min), max: round2(max) }
}

/** Sum of the scored attributes that count; null when none is scored yet. */
export function computeTotal(form: CalibrationForm, attributes: Record<string, number | null>): number | null {
  let sum = 0
  let any = false
  for (const a of form.attributes) {
    if (!countsTowardTotal(a)) continue
    const v = attributes[a.attribute]
    if (typeof v === 'number' && Number.isFinite(v)) {
      sum += v
      any = true
    }
  }
  return any ? round2(sum) : null
}

/** Have all counted attributes been scored? */
export function isComplete(form: CalibrationForm, attributes: Record<string, number | null>): boolean {
  return form.attributes.every((a) => typeof attributes[a.attribute] === 'number')
}

/** Intensities a cupper can pick for a defect: whole steps from 1 up to its maximum. */
export function intensityChoices(defect: CalibrationDefect): number[] {
  const max = Math.max(1, Math.min(10, Math.round(defect.max_intensity)))
  return Array.from({ length: max }, (_, i) => i + 1)
}

/** taint or fault, by the defect's own range. */
export function defectKind(defect: CalibrationDefect | undefined, intensity: number): 'taint' | 'fault' {
  if (!defect || defect.taint_range === null) return 'fault'
  return intensity >= defect.taint_range.min && intensity <= defect.taint_range.max ? 'taint' : 'fault'
}

export type SanitizeResult = { ok: true; value: ScoreInput } | { ok: false; error: string }

/**
 * Clean a guest's score before it is stored: attributes must be on the
 * form's scale (in quarter points, see scaleValues), cups within the
 * session, defects on the form's list, wheel paths real wheel paths. Unknown
 * attributes are dropped, not refused, so an old phone tab does not lose a
 * whole save over one stale key.
 */
export function sanitizeScore(form: CalibrationForm, cups: number, raw: unknown): SanitizeResult {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid score' }
  const r = raw as Record<string, unknown>

  const attributes: Record<string, number | null> = {}
  const rawAttrs = r.attributes && typeof r.attributes === 'object' ? (r.attributes as Record<string, unknown>) : {}
  for (const a of form.attributes) {
    const v = rawAttrs[a.attribute]
    if (v === null || v === undefined || v === '') continue
    const n = typeof v === 'number' ? v : Number(v)
    if (!Number.isFinite(n)) return { ok: false, error: `Invalid value for ${a.attribute}` }
    if (!scaleValues(a.scale).some((x) => Math.abs(x - n) < 0.001)) return { ok: false, error: `${a.attribute} is off its scale` }
    attributes[a.attribute] = round2(n)
  }

  const byName = new Map(form.defects.map((d) => [d.name, d] as const))
  const cupDefects: CupDefect[] = []
  const seenCups = new Set<number>()
  const rawDefects = Array.isArray(r.cup_defects) ? r.cup_defects : []
  for (const item of rawDefects) {
    if (!item || typeof item !== 'object') continue
    const d = item as Record<string, unknown>
    const cup = Number(d.cup)
    const name = typeof d.defect === 'string' ? d.defect : ''
    const intensity = Number(d.intensity)
    const def = byName.get(name)
    if (!Number.isInteger(cup) || cup < 1 || cup > cups) return { ok: false, error: 'Cup number out of range' }
    if (!def) return { ok: false, error: `Unknown defect ${name}` }
    if (!Number.isFinite(intensity) || intensity <= 0 || intensity > def.max_intensity) return { ok: false, error: `Intensity out of range for ${name}` }
    if (seenCups.has(cup)) continue
    seenCups.add(cup)
    cupDefects.push({ cup, defect: name, intensity: round2(intensity) })
  }
  cupDefects.sort((a, b) => a.cup - b.cup)

  const descriptors = sanitizePicks(r.descriptors, DESCRIPTOR_CAP)
  const notesRaw = typeof r.notes === 'string' ? r.notes.trim() : ''
  const notes = notesRaw ? notesRaw.slice(0, NOTES_MAX) : null

  return { ok: true, value: { attributes, cup_defects: cupDefects, descriptors, notes } }
}
