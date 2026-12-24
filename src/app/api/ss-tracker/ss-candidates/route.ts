import { NextRequest, NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase-server'
import { canViewSamples } from '@/lib/auth/sample-access'
import { loadLabScope, readsAllLabs, resolveLabView } from '@/lib/auth/lab-scope'
import { todayInBrazil } from '@/lib/ss-tracker/dates'
import { loadTrackerRows } from '@/lib/ss-tracker/load'
import { loadSsCandidates } from '@/lib/ss-tracker/ss-candidates'

const admin = () =>
  createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )

/**
 * GET /api/ss-tracker/ss-candidates?rowKey=<key>&lab=<id>
 * The SS samples "Match an SS" offers for one tracker row: live SS of the row's client with no PSS
 * link, in the caller's lab view, newest first, at most 50, each named by certificate number, else
 * container, else the exporter's sample number. Internal lab users with view_samples only; the row is re-read on the server, so a
 * row key of a lab the caller cannot see is unknown. Matching itself is PATCH /api/ss-tracker/row.
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    // Spec §9: internal lab users with view_samples, as the menu shows the page.
    if (!(await canViewSamples(supabase as any, user.id))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const rowKey = request.nextUrl.searchParams.get('rowKey')?.trim()
    if (!rowKey) return NextResponse.json({ error: 'invalid_query' }, { status: 400 })

    const scope = await loadLabScope(supabase as any, user.id)
    const view = resolveLabView(scope, request.nextUrl.searchParams.get('lab'))
    const confined = !readsAllLabs(scope)
    const db = admin()
    const row = (await loadTrackerRows(db, { labId: view.labId, confined, today: todayInBrazil(new Date()) }))
      .find((r) => r.rowKey === rowKey)
    if (!row) return NextResponse.json({ error: 'unknown_row' }, { status: 404 })

    const candidates = await loadSsCandidates(db, { clientId: row.clientId, labId: view.labId, confined })
    return NextResponse.json({ candidates })
  } catch (error) {
    console.error('[ss-tracker] SS candidates failed:', error)
    return NextResponse.json({ error: 'Could not load the SS samples' }, { status: 500 })
  }
}
