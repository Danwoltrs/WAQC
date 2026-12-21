import { NextRequest, NextResponse } from 'next/server'
import { isUuid, requireQcPortal } from '@/lib/portal/qc-portal-gate'
import { portalSession } from '@/lib/calibration/portal'
import { guestReportPdf } from '@/lib/calibration/guest-pdf'
import { isLocale } from '@/lib/calibration/types'

/** The guest report PDF of a calibration the caller's company took part in. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireQcPortal(request, {})
  if (!gate.ok) return gate.response
  const { id } = await params
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const asked = new URL(request.url).searchParams.get('lang')
  const lang = asked && isLocale(asked) ? asked : null
  try {
    const session = await portalSession(gate.ctx.admin, gate.ctx.companyId, id)
    if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return await guestReportPdf(gate.ctx.admin, session, lang)
  } catch (e) {
    console.error('portal calibration report failed', (e as Error).message)
    return NextResponse.json({ error: 'Could not load the report' }, { status: 500 })
  }
}
