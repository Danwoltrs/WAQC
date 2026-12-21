import { lotFactsLine } from './lot-facts'
import { loadLabelPhotoRows, signedLabelPhotos } from './label-photos'
import { overallRanking, type CalibrationReport } from './report'
import { isRevealed, loadReport, toSession, type Db } from './server'
import type { LabelPhotoView, Locale } from './types'

export interface TripVisitLot {
  sample_id: string
  position: number
  flight: number
  name: string
  facts: string
  place: number | null
  mean: number | null
  photos: LabelPhotoView[]
}

export interface TripVisitCalibration {
  id: string
  title: string
  session_date: string
  status: 'draft' | 'open' | 'revealed' | 'closed'
  default_locale: Locale
  lots: number
  cuppers: number
  qc_url: string | null
  results: TripVisitLot[] | null
}

/** A revealed report's lots for the trip card: best place first, unranked last, then in table order. */
export function tripVisitLots(report: CalibrationReport, photos: Record<string, LabelPhotoView[]>, locale: Locale): TripVisitLot[] {
  const place = new Map(overallRanking(report).map((r) => [r.sample_id, r.place] as const))
  const mean = new Map((report.standings?.lots ?? []).map((l) => [l.sample_id, l.mean] as const))
  return report.lots
    .map(({ sample }) => ({
      sample_id: sample.id,
      position: sample.position,
      flight: sample.flight,
      name: sample.name,
      facts: lotFactsLine(locale, sample),
      place: place.get(sample.id) ?? null,
      mean: mean.get(sample.id) ?? null,
      photos: photos[sample.id] ?? [],
    }))
    .sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || a.position - b.position)
}

/**
 * The live calibrations started from a visit, oldest first. Results (lots,
 * places, photos) only once revealed, so a blind table stays blind.
 */
export async function loadTripVisitCalibrations(d: Db, itemId: string, view: 'staff' | 'guest', origin: string): Promise<TripVisitCalibration[]> {
  const { data, error } = await d
    .from('calibration_sessions')
    .select('*')
    .eq('trip_plan_item_id', itemId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
  if (error) throw new Error(`trip visit calibrations read failed: ${error.message}`)
  const out: TripVisitCalibration[] = []
  for (const row of data ?? []) {
    const session = toSession(row)
    if (!session) continue
    const [samples, people] = await Promise.all([
      d.from('calibration_samples').select('id').eq('session_id', session.id),
      d.from('calibration_participants').select('id').eq('session_id', session.id).is('removed_at', null),
    ])
    if (samples.error) throw new Error(`calibration samples read failed: ${samples.error.message}`)
    if (people.error) throw new Error(`calibration participants read failed: ${people.error.message}`)
    let results: TripVisitLot[] | null = null
    if (isRevealed(session)) {
      const report = await loadReport(d, session)
      const photos = await signedLabelPhotos(d, await loadLabelPhotoRows(d, session.id))
      results = tripVisitLots(report, photos, session.default_locale)
    }
    out.push({
      id: session.id,
      title: session.title,
      session_date: session.session_date,
      status: session.status,
      default_locale: session.default_locale,
      lots: samples.data?.length ?? 0,
      cuppers: people.data?.length ?? 0,
      qc_url: view === 'staff' ? `${origin}/calibration/${session.id}` : null,
      results,
    })
  }
  return out
}
