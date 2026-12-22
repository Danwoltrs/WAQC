import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { tinLabelsPendingToday } from '@/lib/tin-labels-pending'

/**
 * GET /api/samples/tin-labels/pending-today
 *
 * Samples certified today (Santos time) whose tin label has not been printed.
 * Drives both the button's badge and the batch it prints, so the two can never
 * disagree.
 */
export async function GET() {
  try {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const sampleIds = await tinLabelsPendingToday(supabase as any, new Date())
    return NextResponse.json({ sample_ids: sampleIds, count: sampleIds.length })
  } catch (error) {
    console.error('Error in GET /api/samples/tin-labels/pending-today:', error)
    return NextResponse.json({
      error: 'Failed to load the tin labels to print',
      details: (error as { message?: string } | null)?.message || String(error),
    }, { status: 500 })
  }
}
