import { NextResponse, type NextRequest } from 'next/server'
import { sampleFieldPatch } from '@/lib/calibration/sample-fields'
import { sanitizeGrading } from '@/lib/calibration/grading'
import { SAMPLE_COLUMNS, db, fail, handle, json, loadSamples, loadSessionById, requireStaff, toSample } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string; sampleId: string }> }

/** PATCH: a lot's fields, and/or its green grading ({ grading: {...} } or { grading: null } to clear). */
export const PATCH = handle('update sample', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id, sampleId } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Invalid body', 400)

  const update: Record<string, unknown> = sampleFieldPatch(body)
  if ('name' in update && !update.name) return fail('A lot needs a name', 400)
  if ('grading' in body) update.grading = body.grading === null ? null : sanitizeGrading(body.grading, staff.name)
  if (Object.keys(update).length === 0) return fail('Nothing to update', 400)

  const { data, error } = await d
    .from('calibration_samples')
    .update(update)
    .eq('id', sampleId)
    .eq('session_id', id)
    .select(SAMPLE_COLUMNS)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return fail('Not found', 404)
  return json({ sample: toSample(data) })
})

/** DELETE: remove a lot (and its scores) and close the gap in the numbering. */
export const DELETE = handle('delete sample', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id, sampleId } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const { error } = await d.from('calibration_samples').delete().eq('id', sampleId).eq('session_id', id)
  if (error) throw new Error(error.message)
  const rest = await loadSamples(d, id)
  if (rest.length) {
    const { error: e2 } = await d.rpc('calibration_reorder_samples', { p_session: id, p_ids: rest.map((s) => s.id) })
    if (e2) throw new Error(e2.message)
  }
  // Drop the lot from everyone's ranking.
  const { data: ranked } = await d.from('calibration_participants').select('id, preference_order').eq('session_id', id).contains('preference_order', [sampleId])
  for (const p of ranked ?? []) {
    await d.from('calibration_participants').update({ preference_order: (p.preference_order as string[]).filter((x) => x !== sampleId) }).eq('id', p.id)
  }
  return json({ samples: await loadSamples(d, id) })
})
