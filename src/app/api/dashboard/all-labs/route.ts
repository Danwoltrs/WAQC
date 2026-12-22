import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { loadAllLabs } from '@/lib/dashboard/all-labs'
import type { AllLabsPeriod } from '@/lib/dashboard/periods'
import { loadDashboardViewer } from '@/lib/dashboard/viewer'

export const dynamic = 'force-dynamic'

const PERIODS: readonly string[] = ['4w', '12w', 'year']

/** GET /api/dashboard/all-labs?period=4w|12w|year — Santos staff only. */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const viewer = await loadDashboardViewer(supabase as any, user.id, null)
    if (!viewer?.canSeeAllLabs) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const asked = new URL(request.url).searchParams.get('period') ?? ''
    const period = (PERIODS.includes(asked) ? asked : '12w') as AllLabsPeriod
    return NextResponse.json(await loadAllLabs(supabase as any, period, new Date()))
  } catch (error) {
    console.error('Error in GET /api/dashboard/all-labs:', error)
    return NextResponse.json({ error: 'Could not load all labs' }, { status: 500 })
  }
}
