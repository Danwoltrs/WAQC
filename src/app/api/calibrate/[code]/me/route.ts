import type { NextRequest } from 'next/server'
import { keepLockedOrder } from '@/lib/calibration/flights'
import { NAME_MAX } from '@/lib/calibration/types'
import {
  PARTICIPANT_COLUMNS, acceptsScores, cleanText, db, fail, guestFromRequest, handle, json, loadCompanies, loadSamples, loadSessionByCode, sanitizeLocale, toParticipant,
} from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string }> }

/**
 * PATCH { display_name?, session_company_id?, company_name?, locale?,
 * preference_order?, preference_note? }: the guest's own details and their
 * ranking of the lots. Language may change at any time; the rest only while
 * the session takes scores, and never a locked flight's ranking.
 */
export const PATCH = handle('update me', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  const me = await guestFromRequest(d, request, session.id)
  if (!me) return fail('unauthorized', 401)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('invalid', 400)

  const update: Record<string, unknown> = {}
  if ('locale' in body) update.locale = sanitizeLocale(body.locale, me.locale)

  const editing = ['display_name', 'session_company_id', 'company_name', 'preference_order', 'preference_note'].some((k) => k in body)
  if (editing && !acceptsScores(session)) return fail('closed', 409)

  if ('display_name' in body) {
    const name = cleanText(body.display_name, NAME_MAX)
    if (!name) return fail('name_required', 400)
    update.display_name = name
  }
  if ('session_company_id' in body || 'company_name' in body) {
    const companies = await loadCompanies(d, session.id)
    const picked = typeof body.session_company_id === 'string' ? companies.find((c) => c.id === body.session_company_id) : undefined
    update.session_company_id = picked?.id ?? null
    update.company_name = picked?.name ?? cleanText(body.company_name, 120)
  }
  if ('preference_order' in body) {
    if (!Array.isArray(body.preference_order)) return fail('invalid', 400)
    const lots = await loadSamples(d, session.id)
    const valid = new Set(lots.map((s) => s.id))
    const order: string[] = []
    for (const id of body.preference_order) if (typeof id === 'string' && valid.has(id) && !order.includes(id)) order.push(id)
    // A locked flight's ranking stays as it was.
    update.preference_order = keepLockedOrder(me.preference_order ?? [], order, lots, session.locked_flights)
  }
  if ('preference_note' in body) update.preference_note = cleanText(body.preference_note, 1000)
  if (Object.keys(update).length === 0) return fail('invalid', 400)

  const { data, error } = await d.from('calibration_participants').update(update).eq('id', me.id).select(PARTICIPANT_COLUMNS).single()
  if (error) throw new Error(error.message)
  return json({ me: toParticipant(data) })
})
