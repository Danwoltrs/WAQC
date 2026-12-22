import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveLabSourceIds } from '@/lib/sample-group'
import { selectInChunks } from '@/lib/supabase-in-chunks'
import { santosDayRangeUtc } from '@/lib/tin-label-batch'

const PRINTABLE_STAGES = ['certified', 'rejected']

/**
 * The lots certified today (Santos time) whose tin label is not printed yet.
 * Shared by the QC Samples button and the main page. A contract row's
 * certificate counts for its lot: the tin is one per physical sample, so every
 * id is resolved to its lab unit before the printed check.
 *
 * `labId` keeps to one laboratory; without it, every one the caller may read.
 * Throws on a failed read, so an error never reads as "nothing to print".
 */
export async function tinLabelsPendingToday(db: SupabaseClient, now: Date, labId?: string): Promise<string[]> {
  const { startUtc, endUtc } = santosDayRangeUtc(now)
  const { data: certs, error: certError } = await (db as any)
    .from('certificates')
    .select('sample_id')
    .not('certificate_number', 'is', null)
    .gte('created_at', startUtc.toISOString())
    .lt('created_at', endUtc.toISOString())
  if (certError) throw certError

  const certified = [...new Set(((certs ?? []) as Array<{ sample_id: string | null }>).map((c) => c.sample_id))]
    .filter((id): id is string => !!id)
  if (certified.length === 0) return []
  const lots = [...new Set((await resolveLabSourceIds(db as any, certified)).values())]

  const { data, error } = await selectInChunks<{ id: string }>(lots, (chunk) => {
    const q = (db as any)
      .from('samples')
      .select('id')
      .in('id', chunk)
      .in('workflow_stage', PRINTABLE_STAGES)
      .is('tin_label_printed_at', null)
      .is('deleted_at', null)
    return labId ? q.eq('laboratory_id', labId) : q
  })
  if (error) throw error
  return (data ?? []).map((s) => s.id)
}
