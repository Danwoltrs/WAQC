import { NextRequest, NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase-server'
import { canViewSamples } from '@/lib/auth/sample-access'
import { loadLabScope, readsAllLabs, resolveLabView } from '@/lib/auth/lab-scope'
import { todayInBrazil } from '@/lib/ss-tracker/dates'
import { loadTrackerRows } from '@/lib/ss-tracker/load'

const admin = () =>
  createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )

/**
 * GET /api/ss-tracker?lab=<id>
 * The SS tracker rows of the caller's laboratory; HQ may ask for another one and
 * gets it read-only. Staff only. The rows are read with the service role (the
 * sys contracts and legs included), so the lab view decides what is listed, and
 * a caller confined to their own lab gets none of another lab's samples.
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

    const scope = await loadLabScope(supabase as any, user.id)
    const view = resolveLabView(scope, request.nextUrl.searchParams.get('lab'))
    const today = todayInBrazil(new Date())
    // A lab user confined to their own lab reads no other lab's samples, not even a shared contract's.
    const rows = await loadTrackerRows(admin(), { labId: view.labId, confined: !readsAllLabs(scope), today })
    return NextResponse.json({ rows, labId: view.labId, readOnly: view.readOnly, today })
  } catch (error) {
    console.error('[ss-tracker] GET failed:', error)
    return NextResponse.json({ error: 'Could not load the SS tracker' }, { status: 500 })
  }
}
