/** The editable text fields of a calibration lot, cleaned from a request body. */
export const SAMPLE_TEXT_FIELDS = [
  ['name', 120],
  ['origin', 80],
  ['region', 80],
  ['exporter', 120],
  ['reference', 120],
  ['variety', 120],
  ['process', 80],
  ['crop_year', 20],
  ['screen', 40],
  ['quality', 160],
  ['notes', 1000],
] as const

export type SampleTextField = (typeof SAMPLE_TEXT_FIELDS)[number][0]

function clean(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

/** Every text field from `raw` (absent ones become null). */
export function sampleFields(raw: unknown): Record<SampleTextField, string | null> {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = {} as Record<SampleTextField, string | null>
  for (const [k, max] of SAMPLE_TEXT_FIELDS) out[k] = clean(r[k], max)
  return out
}

/** Only the text fields present in `raw`, for a partial update. */
export function sampleFieldPatch(raw: unknown): Partial<Record<SampleTextField, string | null>> {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out: Partial<Record<SampleTextField, string | null>> = {}
  for (const [k, max] of SAMPLE_TEXT_FIELDS) if (k in r) out[k] = clean(r[k], max)
  return out
}
