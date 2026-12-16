import {
  PREDEFINED_DEFECT_TEMPLATES,
  calculatePrimaryDefects,
  calculateSecondaryDefects,
  type DefectTemplate,
} from '@/types/defect-configuration'
import { standardAspectOptions } from '@/lib/aspect-options'

/**
 * The green grading Wolthers records for a calibration lot: the same
 * measurements the lab grades a contract lot on (moisture, water activity,
 * density, screen, defect count, aspect), with the defect equivalents worked
 * out from the house defect templates. Done beforehand, or at the table with
 * the guests watching.
 */
export interface Grading {
  sample_weight_g: number | null
  moisture: number | null
  water_activity: number | null
  density: number | null
  green_aspect: string | null
  roast_aspect: string | null
  /** Percent of the sample on each sieve, keyed "19", "18", ..., "below". */
  screens: Record<string, number>
  defect_template: string
  /** Bean counts per defect name of the template. */
  defects: Record<string, number>
  primary: number | null
  secondary: number | null
  total: number | null
  quakers: number | null
  notes: string | null
  graded_by: string | null
  graded_at: string | null
}

/** Sieves offered on the form, largest first. */
export const SIEVES = ['20', '19', '18', '17', '16', '15', '14', '13', 'below'] as const

export const DEFAULT_DEFECT_TEMPLATE = PREDEFINED_DEFECT_TEMPLATES[0]?.id ?? 'brazil-sca-standard'

export function defectTemplate(id: string | null | undefined): DefectTemplate {
  return PREDEFINED_DEFECT_TEMPLATES.find((t) => t.id === id) ?? PREDEFINED_DEFECT_TEMPLATES[0]
}

export function defectTemplateOptions(): { id: string; name: string }[] {
  return PREDEFINED_DEFECT_TEMPLATES.map((t) => ({ id: t.id, name: t.name }))
}

export function greenAspectOptions(): string[] {
  return standardAspectOptions('green').map((o) => o.label)
}

export function roastAspectOptions(): string[] {
  return standardAspectOptions('roast').map((o) => o.label)
}

export function emptyGrading(): Grading {
  return {
    sample_weight_g: 300,
    moisture: null,
    water_activity: null,
    density: null,
    green_aspect: null,
    roast_aspect: null,
    screens: {},
    defect_template: DEFAULT_DEFECT_TEMPLATE,
    defects: {},
    primary: null,
    secondary: null,
    total: null,
    quakers: null,
    notes: null,
    graded_by: null,
    graded_at: null,
  }
}

function num(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n) || n < min || n > max) return null
  return Math.round(n * 1000) / 1000
}

function text(v: unknown, max = 200): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

/**
 * Clean a grading from the staff form and work out the defect equivalents.
 * Out-of-range numbers become null rather than failing the save: the form
 * shows what was kept.
 */
export function sanitizeGrading(raw: unknown, gradedBy: string | null, now = new Date()): Grading {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const template = defectTemplate(typeof r.defect_template === 'string' ? r.defect_template : null)
  const known = new Set(template.configuration.defects.map((d) => d.name))

  const defects: Record<string, number> = {}
  const rawDefects = r.defects && typeof r.defects === 'object' ? (r.defects as Record<string, unknown>) : {}
  for (const [name, v] of Object.entries(rawDefects)) {
    if (!known.has(name)) continue
    const n = num(v, 0, 100000)
    if (n !== null && n > 0) defects[name] = Math.round(n)
  }

  const screens: Record<string, number> = {}
  const rawScreens = r.screens && typeof r.screens === 'object' ? (r.screens as Record<string, unknown>) : {}
  for (const sieve of SIEVES) {
    const n = num(rawScreens[sieve], 0, 100)
    if (n !== null && n > 0) screens[sieve] = n
  }

  const hasDefects = Object.keys(defects).length > 0
  const primary = hasDefects ? calculatePrimaryDefects(template.configuration.defects, defects) : null
  const secondary = hasDefects ? calculateSecondaryDefects(template.configuration.defects, defects) : null

  return {
    sample_weight_g: num(r.sample_weight_g, 1, 10000),
    moisture: num(r.moisture, 0, 100),
    water_activity: num(r.water_activity, 0, 1),
    density: num(r.density, 0, 2000),
    green_aspect: text(r.green_aspect),
    roast_aspect: text(r.roast_aspect),
    screens,
    defect_template: template.id,
    defects,
    primary,
    secondary,
    total: primary !== null && secondary !== null ? Math.round((primary + secondary) * 100) / 100 : null,
    quakers: num(r.quakers, 0, 10000),
    notes: text(r.notes, 1000),
    graded_by: gradedBy,
    graded_at: now.toISOString(),
  }
}

/** Has anything been recorded? */
export function isGraded(g: Grading | null | undefined): boolean {
  if (!g) return false
  return (
    g.moisture !== null || g.water_activity !== null || g.density !== null || g.green_aspect !== null ||
    g.roast_aspect !== null || Object.keys(g.screens).length > 0 || Object.keys(g.defects).length > 0 ||
    g.quakers !== null || g.notes !== null
  )
}

/** Share of the sample at or above a sieve, e.g. "17 and up". */
export function screenAtOrAbove(g: Grading, sieve: string): number {
  const idx = SIEVES.indexOf(sieve as (typeof SIEVES)[number])
  if (idx < 0) return 0
  let sum = 0
  for (const s of SIEVES.slice(0, idx + 1)) sum += g.screens[s] ?? 0
  return Math.round(sum * 10) / 10
}

/** The defects found, as bars: most beans first. */
export function defectBars(g: Grading): [string, number][] {
  return Object.entries(g.defects)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/** The screens with beans on them, as bars: largest sieve first. */
export function screenBars(g: Grading): [string, number][] {
  return SIEVES.filter((s) => (g.screens[s] ?? 0) > 0).map((s) => [s, g.screens[s]])
}
