import { NextRequest, NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase-server'
import { loadToday } from '@/lib/dashboard/today'
import { loadDashboardViewer } from '@/lib/dashboard/viewer'

export const dynamic = 'force-dynamic'

/**
 * GET /api/dashboard/today
 * The main page for the caller's own laboratory. `?lab=<id>` opens another
 * one, to look only, for Santos staff; anyone else gets their own.
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const requested = new URL(request.url).searchParams.get('lab')
    const viewer = await loadDashboardViewer(supabase as any, user.id, requested)
    if (!viewer) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const admin = createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    return NextResponse.json(await loadToday(supabase as any, admin as any, viewer, new Date()))
  } catch (error) {
    console.error('Error in GET /api/dashboard/today:', error)
    return NextResponse.json({ error: 'Could not load the dashboard' }, { status: 500 })
  }
}
