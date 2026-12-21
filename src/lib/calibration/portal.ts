import { loadSessionById, type Db } from './server'
import type { CalibrationSession, Locale } from './types'

/** What the portal list shows. Nothing about a trip: no access code, no link. */
export interface PortalCalibrationRow {
  id: string
  title: string
  session_date: string
  location: string | null
  lots: number
  cuppers: number
  default_locale: Locale
}

const SHOWN = ['revealed', 'closed']

async function companySessionIds(d: Db, companyId: string, only?: string): Promise<string[]> {
  let q = d.from('calibration_session_companies').select('session_id').eq('company_id', companyId)
  if (only) q = q.eq('session_id', only)
  const { data, error } = await q
  if (error) throw new Error(`portal calibrations read failed: ${error.message}`)
  return [...new Set((data ?? []).map((r: any) => r.session_id as string))]
}

function countBy(rows: any[] | null): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rows ?? []) m.set(r.session_id, (m.get(r.session_id) ?? 0) + 1)
  return m
}

/** Revealed or closed calibrations the company took part in, newest first. */
export async function portalCalibrations(d: Db, companyId: string): Promise<PortalCalibrationRow[]> {
  const ids = await companySessionIds(d, companyId)
  if (ids.length === 0) return []
  const { data: sessions, error } = await d
    .from('calibration_sessions')
    .select('id, title, session_date, location, default_locale')
    .in('id', ids)
    .in('status', SHOWN)
    .is('deleted_at', null)
    .order('session_date', { ascending: false })
  if (error) throw new Error(`portal calibrations read failed: ${error.message}`)
  const live = (sessions ?? []) as any[]
  if (live.length === 0) return []
  const liveIds = live.map((s) => s.id as string)
  const [samples, people] = await Promise.all([
    d.from('calibration_samples').select('session_id').in('session_id', liveIds),
    d.from('calibration_participants').select('session_id').in('session_id', liveIds).is('removed_at', null),
  ])
  if (samples.error || people.error) throw new Error('portal calibrations count failed')
  const lots = countBy(samples.data)
  const cuppers = countBy(people.data)
  return live.map((s) => ({
    id: s.id,
    title: s.title,
    session_date: s.session_date,
    location: s.location ?? null,
    lots: lots.get(s.id) ?? 0,
    cuppers: cuppers.get(s.id) ?? 0,
    default_locale: s.default_locale,
  }))
}

/** One such session, or null when it is not the company's to see. */
export async function portalSession(d: Db, companyId: string, sessionId: string): Promise<CalibrationSession | null> {
  const ids = await companySessionIds(d, companyId, sessionId)
  if (ids.length === 0) return null
  const session = await loadSessionById(d, sessionId)
  if (!session || !SHOWN.includes(session.status)) return null
  return session
}
