import { NextResponse, type NextRequest } from 'next/server'
import { db, fail, handle, json, loadReport, loadSessionByRef, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * GET: the TV report (notes, flavors and defects by name, ranking), staff
 * only, at any status. `id` may be the session's title and date; `slug` is
 * the address the report page shows.
 */
export const GET = handle('calibration report', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const found = await loadSessionByRef(d, id)
  if (!found) return fail('Not found', 404)
  return json({ report: await loadReport(d, found.session), slug: found.slug })
})
