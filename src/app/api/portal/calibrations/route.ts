import { NextRequest, NextResponse } from 'next/server'
import { requireQcPortal } from '@/lib/portal/qc-portal-gate'
import { portalCalibrations } from '@/lib/calibration/portal'

/** Calibrations the caller's company took part in. No view key: any portal user of the company may see them. */
export async function GET(request: NextRequest) {
  const gate = await requireQcPortal(request, {})
  if (!gate.ok) return gate.response
  try {
    return NextResponse.json({ calibrations: await portalCalibrations(gate.ctx.admin, gate.ctx.companyId) })
  } catch (e) {
    console.error('portal calibrations: read failed', (e as Error).message)
    return NextResponse.json({ error: 'Could not load calibrations' }, { status: 500 })
  }
}
