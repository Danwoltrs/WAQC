import { NextResponse, type NextRequest } from 'next/server'
import { loadLabelPhotoRows, removeLabelPhotos } from '@/lib/calibration/label-photos'
import { db, fail, handle, json, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string; sampleId: string; photoId: string }> }

/** DELETE: drop one label photo from a lot. Staff only. */
export const DELETE = handle('delete lot photo', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id, sampleId, photoId } = await params
  const d = db()
  const row = (await loadLabelPhotoRows(d, id, sampleId)).find((r) => r.id === photoId)
  if (!row) return fail('Not found', 404)
  await removeLabelPhotos(d, [row])
  return json({ ok: true })
})
