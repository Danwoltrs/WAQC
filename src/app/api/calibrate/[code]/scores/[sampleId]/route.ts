import type { NextRequest } from 'next/server'
import { computeTotal, sanitizeScore } from '@/lib/calibration/forms'
import { SCORE_COLUMNS, acceptsScores, db, fail, guestFromRequest, guestLots, handle, json, loadSamples, loadSessionByCode, lockedLot, missingCooledNotes, toScore } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string; sampleId: string }> }

/**
 * PUT { attributes, cup_defects, descriptors, notes, cooled_notes }: the guest's whole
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

  const { data: sample } = await d.from('calibration_samples').select('*').eq('id', sampleId).eq('session_id', session.id).maybeSingle()
  if (!sample) return fail('not_found', 404)
  // A flight not yet on the table is not the guest's to score.
  if (!guestLots(await loadSamples(d, session.id), session).some((s) => s.id === sampleId)) return fail('not_yet', 409)
  // A locked flight's scores are final.
  if (lockedLot(session, sample)) return fail('locked', 409)

  const parsed = sanitizeScore(session.form, session.cups_per_sample, await request.json().catch(() => null))
  if (!parsed.ok) return fail(parsed.error, 400)
  const v = parsed.value

  const row: Record<string, unknown> = {
    session_id: session.id,
    sample_id: sampleId,
    participant_id: me.id,
    attributes: v.attributes,
    total: computeTotal(session.form, v.attributes),
    cup_defects: v.cup_defects,
    descriptors: v.descriptors,
    notes: v.notes,
    cooled_notes: v.cooled_notes ?? null,
  }
  const save = (r: Record<string, unknown>) =>
    d.from('calibration_scores').upsert(r, { onConflict: 'sample_id,participant_id' }).select(SCORE_COLUMNS).single()
  let { data, error } = await save(row)
  // Before migration 20261221000000 the rest still saves; the cooling note waits.
  if (error && missingCooledNotes(error)) {
    const { cooled_notes: _drop, ...rest } = row
    ;({ data, error } = await save(rest))
  }
  if (error) throw new Error(error.message)
  return json({ score: toScore(data) })
})
