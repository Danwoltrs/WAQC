import { selectInChunks } from '@/lib/supabase-in-chunks'
import { CVA_SESSION_TYPE } from '@/lib/cupping-protocol-scope'
import { compareNewness, type CardTableSession } from '@/lib/cupping/card-table'

/**
 * Nothing ever marks a CVA session 'completed' (cva/finalize writes
 * quality_assessments only), so "specialty lots are waiting" cannot read the
 * session status. It is: a CVA session from the last WAITING_CVA_DAYS days
 * that the caller is on and that holds a live lot with no CVA verdict yet.
 */
export const WAITING_CVA_DAYS = 14

/** The newest session holding at least one open lot, or null. */
export function pickWaitingCvaSession(sessions: CardTableSession[], openLotIds: Set<string>): string | null {
  let best: CardTableSession | null = null
  for (const session of sessions) {
    if (!(session.sample_ids ?? []).some((id) => openLotIds.has(id))) continue
    if (!best || compareNewness(session, best) > 0) best = session
  }
  return best?.id ?? null
}

export async function loadWaitingCvaSessionId(db: any, userId: string, today: Date): Promise<string | null> {
  const since = new Date(today.getTime() - WAITING_CVA_DAYS * 86_400_000).toISOString().slice(0, 10)
  const { data: sessionRows, error: sessionsError } = await db
    .from('cupping_sessions')
    .select('id, sample_ids, session_date, created_at')
    .eq('session_type', CVA_SESSION_TYPE)
    .gte('session_date', since)
    .filter('cupper_ids', 'cs', JSON.stringify([userId]))
  if (sessionsError) throw sessionsError
  const sessions = (sessionRows ?? []) as CardTableSession[]
  const lotIds = Array.from(new Set(sessions.flatMap((s) => s.sample_ids ?? [])))
  if (lotIds.length === 0) return null

  const { data: lots, error: lotsError } = await selectInChunks<any>(lotIds, (chunk) =>
    db.from('samples').select('id, lab_source_sample_id, deleted_at').in('id', chunk))
  if (lotsError) throw lotsError
  const live = ((lots ?? []) as any[]).filter((l) => !l.deleted_at)
  const labIdOf = (l: any): string => l.lab_source_sample_id ?? l.id
  const labIds = Array.from(new Set(live.map(labIdOf)))

  // Lab data lives on the lab unit; the newest row wins, as cva/[id] reads it.
  const { data: rows, error: rowsError } = await selectInChunks<any>(labIds, (chunk) =>
    db.from('quality_assessments')
      .select('sample_id, cva_passed, created_at')
      .in('sample_id', chunk)
      .order('created_at', { ascending: false }))
  if (rowsError) throw rowsError
  const newest = new Map<string, any>()
  for (const row of (rows ?? []) as any[]) {
    const seen = newest.get(row.sample_id)
    if (!seen || (row.created_at ?? '') > (seen.created_at ?? '')) newest.set(row.sample_id, row)
  }

  const open = new Set(
    live.filter((l) => (newest.get(labIdOf(l))?.cva_passed ?? null) === null).map((l) => l.id as string),
  )
  return pickWaitingCvaSession(sessions, open)
}
