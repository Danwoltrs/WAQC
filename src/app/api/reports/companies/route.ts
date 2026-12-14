/**
 * GET /api/reports/companies -> { companies: ReportCompanyOption[] }
 * Company picker data (QC clients, importers, roasters) for the Reports page.
 */

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { isInternalStaff } from '@/lib/auth/sample-access'
import { toReportCompanyOptions, type ReportCompanyOptionRow } from '@/lib/reports/report-companies'

export async function GET() {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (!(await isInternalStaff(supabase as any, user.id))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { data, error } = await (supabase as any).rpc('report_company_options')
    if (error) {
      console.error('[reports.companies] rpc failed:', error)
      return NextResponse.json({ error: 'Failed to load companies' }, { status: 500 })
    }

    return NextResponse.json({
      companies: toReportCompanyOptions((data ?? []) as ReportCompanyOptionRow[]),
    })
  } catch (err) {
    console.error('Error in GET /api/reports/companies:', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
