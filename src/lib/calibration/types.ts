import type { AttributeWithScale } from '@/types/cupping-templates'
import type { NumericScale, WordingScale } from '@/types/attribute-scales'

/** The four languages of the guest pages. */
export const LOCALES = ['en', 'pt', 'zh', 'ja'] as const
export type Locale = (typeof LOCALES)[number]

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
}

/**
 * draft: being set up, guests cannot join yet.
 * open: guests join and cup.
 * revealed: results are shown to the table; scores stay editable.
 * closed: read-only; results stay visible.
 */
export const SESSION_STATUSES = ['draft', 'open', 'revealed', 'closed'] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]

export const COMPANY_ROLES = ['buyer', 'roaster', 'importer', 'exporter', 'producer', 'other'] as const
export type CompanyRole = (typeof COMPANY_ROLES)[number]

/** How a lot's cups stand on the table: sideways (one line), two rows, upright (one column), triangle. */
export const CUP_LAYOUTS = ['row', 'two_rows', 'pyramid', 'column', 'triangle'] as const
export type CupLayout = (typeof CUP_LAYOUTS)[number]
export const isCupLayout = (v: unknown): v is CupLayout => (CUP_LAYOUTS as readonly unknown[]).includes(v)
export const MAX_CUPS = 12

/** A defect a cupper can mark on one cup. A subset of TaintFaultDefect. */
export interface CalibrationDefect {
  name: string
  max_intensity: number
  increment: number
  /** null: always a fault. */
  taint_range: { min: number; max: number } | null
}

/** The steps a scale set at setup can be scored in: whole points, halves, quarters. */
export const SCALE_STEPS = [1, 0.5, 0.25] as const

/** A scale set at setup: numbers in one of SCALE_STEPS, or a list of words. */
export type ChosenScale = NumericScale | WordingScale

/**
 * One attribute's scale as set at setup (1 to 7 in quarter points, or a list
 * of words), in place of the form's own. Yes / no attributes keep theirs.
 */
export interface ScaleChoice {
  attribute: string
  scale: ChosenScale
}

/** The cupping form, frozen into the session when it is created. */
export interface CalibrationForm {
  source: 'builtin' | 'quality_template'
  source_id: string
  name: string
  attributes: AttributeWithScale[]
  defects: CalibrationDefect[]
  /** The scales set at setup, already applied to the attributes above; kept so the setup can show them again. */
  scales?: ScaleChoice[] | null
  /** The form's attributes left out at setup. */
  removed?: string[] | null
  /** Attributes added at setup, at the end of the list above; their scales are in `scales`. */
  added?: string[] | null
}

/** What a setup changes on the form it picked: scales, attributes left out, attributes added. */
export interface FormChanges {
  scales: ScaleChoice[]
  removed: string[]
  added: string[]
}

/** At most this many attributes added to a form, each name at most ATTRIBUTE_NAME_MAX long. */
export const MAX_ADDED = 10
export const ATTRIBUTE_NAME_MAX = 40

export type DefectKind = 'taint' | 'fault'

export interface CupDefect {
  /** 1-based cup number. */
  cup: number
  defect: string
  intensity: number
  /**
   * Only on a defect the cupper added (not on the form): taint or fault, as
   * they chose. A form defect takes its kind from the intensity.
   */
  kind?: DefectKind
}

/** A defect a cupper adds that is not on the form: its name at most this long. */
export const DEFECT_NAME_MAX = 40

/** One participant's reading of one lot. */
export interface ScoreInput {
  attributes: Record<string, number | null>
  cup_defects: CupDefect[]
  /** Flavour-wheel paths, each 1-3 strings. */
  descriptors: string[][]
  notes: string | null
  /** How the cup changed as it cooled; apart from the main note. */
  cooled_notes?: string | null
}

export interface ScoreRow extends ScoreInput {
  sample_id: string
  participant_id: string
  total: number | null
  updated_at?: string
}

export interface SessionCompany {
  id: string
  company_id: string | null
  name: string
  role: CompanyRole
  display_order: number
}

export interface CalibrationSample {
  id: string
  /** The lot's number on the table and its card; flights do not change it. */
  position: number
  /** The flight it is cupped in: 1, 2, 3 ... (src/lib/calibration/flights.ts). */
  flight: number
  name: string
  farm: string | null
  producer: string | null
  origin: string | null
  region: string | null
  exporter: string | null
  reference: string | null
  /** One variety or several, comma separated ("Yellow Catuaí, Mundo Novo"). */
  variety: string | null
  process: string | null
  crop_year: string | null
  /** Metres above sea level: "1250" or a range "1100–1250". */
  altitude: string | null
  screen: string | null
  quality: string | null
  notes: string | null
  grading: import('./grading').Grading | null
}

export interface CalibrationSession {
  id: string
  code: string
  title: string
  session_date: string
  location: string | null
  laboratory_id: string | null
  status: SessionStatus
  blind: boolean
  cups_per_sample: number
  cup_layout: CupLayout
  form: CalibrationForm
  show_grading: boolean
  /** Everyone agreed to share: guests see each cupper by name. Off: a personal calibration. */
  share_results: boolean
  default_locale: Locale
  notes: string | null
  /** The flight on the table now; guests see it and the ones before it. */
  active_flight: number
  /** Flights staff have closed: their scores and ranking are final. */
  locked_flights: number[]
  created_at: string
  opened_at: string | null
  revealed_at: string | null
  closed_at: string | null
  /** The trip this calibration was started from, if any. */
  trip_id: string | null
  /** The visit on that trip; null once the visit is deleted. */
  trip_plan_item_id: string | null
}

/** A label photo as the browser sees it: a short-lived signed URL. */
export interface LabelPhotoView {
  id: string
  url: string
}

/** A label photo on its way in: base64 without the `data:` prefix. */
export interface NewLabelPhoto {
  data: string
  type: string
}

export interface Participant {
  id: string
  display_name: string
  company_name: string | null
  session_company_id: string | null
  is_host: boolean
  locale: Locale
  preference_order: string[]
  preference_note: string | null
  joined_at: string
  last_seen_at: string
  has_account: boolean
}

/** Max flavour-wheel picks per lot. The lab's own cap is 5; a calibration table asks for a little more. */
export const DESCRIPTOR_CAP = 8
export const NOTES_MAX = 2000
export const NAME_MAX = 80
