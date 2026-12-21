import { NextResponse, type NextRequest } from 'next/server'
import { checkNewPhotos, loadLabelPhotoRows, saveLabelPhotos, signedLabelPhotos } from '@/lib/calibration/label-photos'
import { db, fail, handle, json, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Ctx = { params: Promise<{ id: string; sampleId: string }> }

/** POST { images: [{ data: base64, type }] }: keep these label photos with the lot. Staff only. */
export const POST = handle('add lot photos', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id, sampleId } = await params
  const d = db()
  const { data: lot, error } = await d.from('calibration_samples').select('id, session_id').eq('id', sampleId).eq('session_id', id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!lot) return fail('Not found', 404)

  const body = await request.json().catch(() => null)
  const existing = await loadLabelPhotoRows(d, id, sampleId)
  const checked = checkNewPhotos(body?.images, existing.length)
  if (!checked.ok) return fail(checked.error, 400)

  await saveLabelPhotos(d, id, sampleId, checked.photos, staff.userId)
  const rows = await loadLabelPhotoRows(d, id, sampleId)
  return json({ photos: (await signedLabelPhotos(d, rows))[sampleId] ?? [] }, 201)
})
