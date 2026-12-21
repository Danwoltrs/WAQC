import { NextResponse } from 'next/server'
import { loadLabelPhotoRows, signedLabelPhotos } from '@/lib/calibration/label-photos'
import { db, fail, handle, json, loadSessionById, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET: every lot's label photos in the session, as signed links keyed by lot. Staff only. */
export const GET = handle('session photos', async (_request: Request, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  if (!(await loadSessionById(d, id))) return fail('Not found', 404)
  return json({ photos: await signedLabelPhotos(d, await loadLabelPhotoRows(d, id)) })
})
