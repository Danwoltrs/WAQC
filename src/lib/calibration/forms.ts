import { CUPPING_ATTRIBUTE_TEMPLATES, type AttributeWithScale } from '@/types/cupping-templates'
import { scoreStep, scoreValues, snapScore, type AttributeScaleType, type WordingScale } from '@/types/attribute-scales'
import {
  BRAZIL_TRADITIONAL_TAINTS_FAULTS,
  SCA_STANDARD_TAINTS_FAULTS,
  type TaintFaultDefect,
} from '@/types/taint-fault-configuration'
import { sanitizePicks } from '@/lib/sensory/picks'
import {
  ATTRIBUTE_NAME_MAX,
  DEFECT_NAME_MAX,
  DESCRIPTOR_CAP,
  MAX_ADDED,
  NOTES_MAX,
  SCALE_STEPS,
  type CalibrationDefect,
  type CalibrationForm,
  type ChosenScale,
  type CupDefect,
  type DefectKind,
  type FormChanges,
  type ScaleChoice,
  type ScoreInput,
} from './types'

const round2 = (n: number) => Math.round(n * 100) / 100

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

const WORDS_MIN = 2
const WORDS_MAX = 10
const MAX_SCALE_VALUES = 401

/**
 * A scale set at setup as the browser sent it, or null when it is not one we
 * can cup with. Numbers: 0 to 100, in one of SCALE_STEPS, ending on a step.
 * Words: 2 to 10 distinct words, lowest first, valued 1, 2, 3...
 */
export function cleanScale(raw: unknown): ChosenScale | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Record<string, unknown>
  if (s.type === 'numeric') {
    const min = Number(s.min)
    const max = Number(s.max)
    const increment = Number(s.increment)
    if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max > 100 || max <= min) return null
    if (!(SCALE_STEPS as readonly number[]).includes(increment)) return null
    const steps = (max - min) / increment
    if (Math.abs(steps - Math.round(steps)) > 1e-9 || steps + 1 > MAX_SCALE_VALUES) return null
    return { type: 'numeric', min, max, increment, exact: true }
  }
  if (s.type === 'wording') {
    const raws = Array.isArray(s.options) ? [...s.options] : []
    // Objects come back from a stored form: put them low to high by value.
    if (raws.every((o) => o && typeof o === 'object')) raws.sort((a: any, b: any) => Number(a.value) - Number(b.value))
    const seen = new Set<string>()
    const labels: string[] = []
    for (const o of raws) {
      const label = (typeof o === 'string' ? o : o && typeof o === 'object' ? String((o as any).label ?? '') : '').trim().slice(0, 40)
      if (!label || seen.has(label.toLowerCase())) continue
      seen.add(label.toLowerCase())
      labels.push(label)
    }
    if (labels.length < WORDS_MIN || labels.length > WORDS_MAX) return null
    return { type: 'wording', exact: true, options: labels.map((label, k) => ({ label, value: k + 1, display_order: k })) }
  }
  return null
}

/**
 * The scales a setup sent, one per attribute (the last one wins), or null
 * when any of them is not one we can cup with.
 */
export function cleanScales(raw: unknown): ScaleChoice[] | null {
  if (raw == null) return []
  if (!Array.isArray(raw)) return null
  const byName = new Map<string, ChosenScale>()
  for (const item of raw.slice(0, 60)) {
    const r = item && typeof item === 'object' ? (item as Record<string, unknown>) : null
    const attribute = r && typeof r.attribute === 'string' ? r.attribute.trim() : ''
    const scale = r ? cleanScale(r.scale) : null
    if (!attribute || !scale) return null
    byName.set(attribute, scale)
  }
  return [...byName].map(([attribute, scale]) => ({ attribute, scale }))
}

/**
 * The attributes a ready-made scale for the whole form lands on: every
 * scored attribute, except that a numeric scale leaves the form's word
 * scales alone (a Bebida stays Strictly Soft to Rio). Yes / no never changes.
 */
export function presetTargets(form: Pick<CalibrationForm, 'attributes'>, type: ChosenScale['type']): string[] {
  return form.attributes
    .filter((a) => a.scale.type === 'numeric' || (type === 'wording' && a.scale.type === 'wording'))
    .map((a) => a.attribute)
}

/** The form with the scales set at setup on their attributes; none keeps the form's own. */
export function applyScales(form: CalibrationForm, scales: ScaleChoice[]): CalibrationForm {
  const byName = new Map(scales.map((c) => [c.attribute, c.scale] as const))
  const applied: ScaleChoice[] = []
  const attributes = form.attributes.map((a) => {
    const scale = a.scale.type === 'boolean' ? undefined : byName.get(a.attribute)
    if (!scale) return a
    applied.push({ attribute: a.attribute, scale })
    return { ...a, scale }
  })
  return { ...form, attributes, scales: applied.length ? applied : null }
}

/** An attribute name as typed at setup: trimmed, single spaces, at most ATTRIBUTE_NAME_MAX long. */
export function cleanAttributeName(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, ATTRIBUTE_NAME_MAX) : ''
}

const names = (raw: unknown, max: number): string[] | null => {
  if (raw == null) return []
  if (!Array.isArray(raw)) return null
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw.slice(0, max)) {
    const n = cleanAttributeName(item)
    if (!n || seen.has(n.toLowerCase())) continue
    seen.add(n.toLowerCase())
    out.push(n)
  }
  return out
}

/** The changes a setup sent (scales, attributes left out, attributes added); null when one cannot be used. */
export function cleanChanges(raw: { scales?: unknown; removed?: unknown; added?: unknown }): FormChanges | null {
  const scales = cleanScales(raw.scales)
  const removed = names(raw.removed, 60)
  const added = names(raw.added, MAX_ADDED)
  if (!scales || !removed || !added) return null
  return { scales, removed, added }
}

/**
 * The form as the setup changed it: the attributes left out gone, the scales
 * set on their attributes, the added ones at the end on their own scales.
 * Null when nothing would be left to cup, or an added attribute has no scale
 * or repeats one already on the form.
 */
export function adaptForm(form: CalibrationForm, changes: FormChanges): CalibrationForm | null {
  const lower = (n: string) => n.toLowerCase()
  const out = new Set(changes.removed.map(lower))
  const kept = form.attributes.filter((a) => !out.has(lower(a.attribute)))
  const removed = form.attributes.filter((a) => out.has(lower(a.attribute))).map((a) => a.attribute)
  const scaleOf = new Map(changes.scales.map((c) => [c.attribute, c.scale] as const))
  const taken = new Set(kept.map((a) => lower(a.attribute)))
  const added: ScaleChoice[] = []
  for (const name of changes.added) {
    const scale = scaleOf.get(name)
    if (!scale || taken.has(lower(name))) return null
    taken.add(lower(name))
    added.push({ attribute: name, scale })
  }
  if (kept.length + added.length === 0) return null
  const applied = applyScales({ ...form, attributes: kept }, changes.scales)
  const scales = [...(applied.scales ?? []), ...added]
  return {
    ...applied,
    attributes: [...applied.attributes, ...added],
    scales: scales.length ? scales : null,
    removed: removed.length ? removed : null,
    added: added.length ? added.map((c) => c.attribute) : null,
  }
}

/** Two scales that score the same: same numbers and step, or the same words. */
export function sameScale(a: AttributeScaleType, b: AttributeScaleType): boolean {
  if (a.type !== b.type || !!(a as { exact?: boolean }).exact !== !!(b as { exact?: boolean }).exact) return false
  if (a.type === 'numeric' && b.type === 'numeric') return a.min === b.min && a.max === b.max && a.increment === b.increment
  if (a.type === 'wording' && b.type === 'wording') {
    const words = (s: WordingScale) => [...s.options].sort((x, y) => x.value - y.value).map((o) => `${o.label}:${o.value}`).join('|')
    return words(a) === words(b)
  }
  return a.type === 'boolean'
}

const fmt = (n: number) => String(Math.round(n * 100) / 100)

/**
 * A scale in a few words, by the step a cupper actually scores in:
 * "1–7 in 0.25", "1–5 in whole points", "Poor to Excellent (5 words)", "Yes / no".
 */
export function scaleSummary(scale: AttributeScaleType): string {
  if (scale.type === 'boolean') return 'Yes / no'
  if (scale.type === 'numeric') {
    const step = scoreStep(scale) ?? scale.increment
    return `${fmt(scale.min)}–${fmt(scale.max)} ${step === 1 ? 'in whole points' : `in ${fmt(step)}`}`
  }
  const words = [...scale.options].sort((a, b) => a.value - b.value).map((o) => o.label)
  return words.length > 1 ? `${words[0]} to ${words[words.length - 1]} (${words.length} words)` : words.join('')
}

/**
 * What the setup changed, for the session header: "adapted, on 1–7 in 0.25",
 * "on scales set for the session", or null when the form is as it came.
 */
export function scalesNote(form: Pick<CalibrationForm, 'scales' | 'removed' | 'added'>): string | null {
  const list = form.scales ?? []
  const adapted = !!(form.removed?.length || form.added?.length)
  const on = !list.length ? null : list.every((c) => sameScale(c.scale, list[0].scale)) ? `on ${scaleSummary(list[0].scale)}` : 'on scales set for the session'
  return [adapted ? 'adapted' : null, on].filter(Boolean).join(', ') || null
}

/** A stored form's scales, read from the old single scale (`main_scale`) too. */
function storedScales(f: Record<string, any>): ScaleChoice[] | null {
  if (Array.isArray(f.scales)) {
    const list = cleanScales(f.scales)
    return list && list.length ? list : null
  }
  const main = f.main_scale
  if (main && typeof main === 'object' && Array.isArray(main.attributes)) {
    const scale = cleanScale(main.scale)
    const names = main.attributes.filter((a: unknown): a is string => typeof a === 'string' && !!a.trim())
    return scale && names.length ? names.map((attribute: string) => ({ attribute, scale })) : null
  }
  return null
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
    ...(f.scales || f.main_scale ? { scales: storedScales(f) } : {}),
    ...(Array.isArray(f.removed) && f.removed.length ? { removed: names(f.removed, 60) } : {}),
    ...(Array.isArray(f.added) && f.added.length ? { added: names(f.added, MAX_ADDED) } : {}),
  }
}

/** The values a cupper can pick for an attribute, low to high: quarter points (see scoreValues). */
export const scaleValues = scoreValues
export { snapScore }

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
export function defectKind(defect: CalibrationDefect | undefined, intensity: number): DefectKind {
  if (!defect || defect.taint_range === null) return 'fault'
  return intensity >= defect.taint_range.min && intensity <= defect.taint_range.max ? 'taint' : 'fault'
}

/** A marked cup's kind: the cupper's choice on a defect they added, else the form defect's range. */
export function markKind(defect: CalibrationDefect | undefined, mark: Pick<CupDefect, 'intensity' | 'kind'>): DefectKind {
  return mark.kind ?? defectKind(defect, mark.intensity)
}

/** The top intensity of a defect a cupper adds: the form's highest, else 10. */
export function addedDefectMax(defects: readonly CalibrationDefect[]): number {
  const top = Math.max(0, ...defects.map((d) => Math.round(d.max_intensity)))
  return top >= 1 ? Math.min(10, top) : 10
}

/** A defect name a cupper typed, tidied; null when empty. */
export function cleanDefectName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, DEFECT_NAME_MAX).trim()
  return t || null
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
  const byKey = new Map(form.defects.map((d) => [d.name.toLowerCase(), d] as const))
  const addedMax = addedDefectMax(form.defects)
  const cupDefects: CupDefect[] = []
  const seenCups = new Set<number>()
  const rawDefects = Array.isArray(r.cup_defects) ? r.cup_defects : []
  for (const item of rawDefects) {
    if (!item || typeof item !== 'object') continue
    const d = item as Record<string, unknown>
    const cup = Number(d.cup)
    const intensity = Number(d.intensity)
    if (!Number.isInteger(cup) || cup < 1 || cup > cups) return { ok: false, error: 'Cup number out of range' }
    // A form defect by its name (any case); else one the cupper added, which says taint or fault.
    const typed = typeof d.defect === 'string' ? d.defect : ''
    const def = byName.get(typed) ?? byKey.get(cleanDefectName(typed)?.toLowerCase() ?? '')
    const kind = d.kind === 'taint' || d.kind === 'fault' ? d.kind : null
    const added = def ? null : cleanDefectName(typed)
    if (!def && !(added && kind)) return { ok: false, error: `Unknown defect ${typed}` }
    const max = def ? def.max_intensity : addedMax
    if (!Number.isFinite(intensity) || intensity <= 0 || intensity > max) return { ok: false, error: `Intensity out of range for ${typed}` }
    if (seenCups.has(cup)) continue
    seenCups.add(cup)
    cupDefects.push(def ? { cup, defect: def.name, intensity: round2(intensity) } : { cup, defect: added!, intensity: Math.round(intensity), kind: kind! })
  }
  cupDefects.sort((a, b) => a.cup - b.cup)

  const descriptors = sanitizePicks(r.descriptors, DESCRIPTOR_CAP)
  const text = (v: unknown) => {
    const t = typeof v === 'string' ? v.trim() : ''
    return t ? t.slice(0, NOTES_MAX) : null
  }

  return { ok: true, value: { attributes, cup_defects: cupDefects, descriptors, notes: text(r.notes), cooled_notes: text(r.cooled_notes) } }
}
