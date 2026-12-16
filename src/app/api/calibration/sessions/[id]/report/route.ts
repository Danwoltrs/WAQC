import { NextResponse, type NextRequest } from 'next/server'
import { db, fail, handle, json, loadReport, loadSessionById, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET: the TV report (notes, flavors and defects by name, ranking), staff only, at any status. */
export const GET = handle('calibration report', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  return json({ report: await loadReport(d, session) })
})
