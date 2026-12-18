/** The editable text fields of a calibration lot, cleaned from a request body. */
export const SAMPLE_TEXT_FIELDS = [
  ['name', 120],
  ['farm', 120],
  ['producer', 120],
  ['origin', 80],
  ['region', 80],
  ['exporter', 120],
  ['reference', 120],
  ['variety', 240],
  ['process', 80],
  ['crop_year', 20],
  ['altitude', 40],
  ['screen', 40],
  ['quality', 160],
  ['notes', 1000],
] as const

export type SampleTextField = (typeof SAMPLE_TEXT_FIELDS)[number][0]

/** Added by migration 20261220000000; a lot saves without them until it runs. */
export const LOT_DETAIL_FIELDS = ['farm', 'producer', 'altitude'] as const

function clean(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

/**
 * Altitude in metres as "1250" or "1100–1250", however it was typed
 * ("1.100 - 1.250 m", "1100 to 1250 masl"). Anything else stays as written.
 */
export function cleanAltitude(v: string | null): string | null {
  if (!v) return null
  const nums = (v.replace(/(\d)[.,\s](?=\d{3}\b)/g, '$1').match(/\d+/g) ?? []).map(Number).filter((n) => n > 0 && n < 7000)
  if (nums.length === 1) return String(nums[0])
  if (nums.length === 2) {
    const [lo, hi] = nums[0] <= nums[1] ? nums : [nums[1], nums[0]]
    return lo === hi ? String(lo) : `${lo}–${hi}`
  }
  return v
}

const tidy = (k: SampleTextField, v: string | null) => (k === 'altitude' ? cleanAltitude(v) : v)

/** Every text field from `raw` (absent ones become null). */
export function sampleFields(raw: unknown): Record<SampleTextField, string | null> {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = {} as Record<SampleTextField, string | null>
  for (const [k, max] of SAMPLE_TEXT_FIELDS) out[k] = tidy(k, clean(r[k], max))
  return out
}

/** Only the text fields present in `raw`, for a partial update. */
export function sampleFieldPatch(raw: unknown): Partial<Record<SampleTextField, string | null>> {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out: Partial<Record<SampleTextField, string | null>> = {}
  for (const [k, max] of SAMPLE_TEXT_FIELDS) if (k in r) out[k] = tidy(k, clean(r[k], max))
  return out
}
