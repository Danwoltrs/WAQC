import { NextResponse, type NextRequest } from 'next/server'
import { cleanText, db, fail, handle, json, loadSessionById, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string; participantId: string }> }

/** PATCH { display_name?, company_name?, is_host? }: fix a cupper's name or mark them as the Wolthers reference. */
export const PATCH = handle('update participant', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id, participantId } = await params
  const d = db()
  if (!(await loadSessionById(d, id))) return fail('Not found', 404)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Invalid body', 400)
  const update: Record<string, unknown> = {}
  if ('display_name' in body) {
    const name = cleanText(body.display_name, 80)
    if (!name) return fail('A name is required', 400)
    update.display_name = name
  }
  if ('company_name' in body) update.company_name = cleanText(body.company_name, 120)
  if ('is_host' in body) update.is_host = body.is_host === true
  if (Object.keys(update).length === 0) return fail('Nothing to update', 400)
  const { error } = await d.from('calibration_participants').update(update).eq('id', participantId).eq('session_id', id)
  if (error) throw new Error(error.message)
  return json({ ok: true })
})

/** DELETE: take a cupper off the table. Their scores stay stored but leave the results. */
export const DELETE = handle('remove participant', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id, participantId } = await params
  const d = db()
  if (!(await loadSessionById(d, id))) return fail('Not found', 404)
  const { error } = await d.from('calibration_participants').update({ removed_at: new Date().toISOString() }).eq('id', participantId).eq('session_id', id)
  if (error) throw new Error(error.message)
  return json({ ok: true })
})
