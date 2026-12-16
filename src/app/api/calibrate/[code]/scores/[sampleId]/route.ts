import type { NextRequest } from 'next/server'
import { computeTotal, sanitizeScore } from '@/lib/calibration/forms'
import { SCORE_COLUMNS, acceptsScores, db, fail, guestFromRequest, handle, json, loadSessionByCode, toScore } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string; sampleId: string }> }

/**
 * PUT { attributes, cup_defects, descriptors, notes }: the guest's whole
 * reading of one lot, replacing what was there. The phone saves after every
 * change, so the last write wins.
 */
export const PUT = handle('save score', async (request: NextRequest, { params }: Ctx) => {
  const { code, sampleId } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  const me = await guestFromRequest(d, request, session.id)
  if (!me) return fail('unauthorized', 401)
  if (!acceptsScores(session)) return fail('closed', 409)

  const { data: sample } = await d.from('calibration_samples').select('id').eq('id', sampleId).eq('session_id', session.id).maybeSingle()
  if (!sample) return fail('not_found', 404)

  const parsed = sanitizeScore(session.form, session.cups_per_sample, await request.json().catch(() => null))
  if (!parsed.ok) return fail(parsed.error, 400)
  const v = parsed.value

  const { data, error } = await d
    .from('calibration_scores')
    .upsert(
      {
        session_id: session.id,
        sample_id: sampleId,
        participant_id: me.id,
        attributes: v.attributes,
        total: computeTotal(session.form, v.attributes),
        cup_defects: v.cup_defects,
        descriptors: v.descriptors,
        notes: v.notes,
      },
      { onConflict: 'sample_id,participant_id' },
    )
    .select(SCORE_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return json({ score: toScore(data) })
})
