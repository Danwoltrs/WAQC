import { NextResponse, type NextRequest } from 'next/server'
import { isComplete } from '@/lib/calibration/forms'
import { MAX_CUPS, SESSION_STATUSES, isCupLayout, type SessionStatus } from '@/lib/calibration/types'
import { cleanCompanies, resolveForm } from '@/lib/calibration/session-input'
import {
  cleanText, db, fail, handle, json, loadCompanies, loadCompanyRequests, loadParticipants, loadSamples, loadScores, loadSessionById, loadSessionByRef, requireStaff, sanitizeLocale,
} from '@/lib/calibration/server'
import { loadTripLink } from '@/lib/calibration/trip-link'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * GET: the session with its companies, lots, cuppers, how far each cupper has
 * got, and company sign-ups; `slug` is its title-and-date address.
 */
export const GET = handle('read session', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const d = db()
  const found = await loadSessionByRef(d, (await params).id)
  if (!found) return fail('Not found', 404)
  const { session, slug } = found
  const id = session.id
  const [companies, samples, participants, scores, companyRequests, trip] = await Promise.all([
    loadCompanies(d, id), loadSamples(d, id), loadParticipants(d, id), loadScores(d, id), loadCompanyRequests(d, id), loadTripLink(d, session),
  ])
  const progress = participants.map((p) => {
    const mine = scores.filter((s) => s.participant_id === p.id)
    return {
      participant_id: p.id,
      complete: mine.filter((s) => isComplete(session.form, s.attributes)).length,
      started: mine.length,
      cups_flagged: mine.reduce((n, s) => n + s.cup_defects.length, 0),
      ranked: p.preference_order.length,
    }
  })
  const perSample = samples.map((s) => {
    const rows = scores.filter((r) => r.sample_id === s.id)
    return { sample_id: s.id, complete: rows.filter((r) => isComplete(session.form, r.attributes)).length, started: rows.length }
  })
  return json({ session, slug, companies, samples, participants, progress, per_sample: perSample, score_count: scores.length, company_requests: companyRequests, trip })
})

const STAMP: Partial<Record<SessionStatus, 'opened_at' | 'revealed_at' | 'closed_at'>> = {
  open: 'opened_at',
  revealed: 'revealed_at',
  closed: 'closed_at',
}

/** PATCH: settings, status, the companies list, or the form (only before any score). */
export const PATCH = handle('update session', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Invalid body', 400)

  const update: Record<string, unknown> = {}
  if ('title' in body) {
    const title = cleanText(body.title, 160)
    if (!title) return fail('A title is required', 400)
    update.title = title
  }
  if ('session_date' in body) {
    if (typeof body.session_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.session_date)) return fail('Invalid date', 400)
    update.session_date = body.session_date
  }
  if ('location' in body) update.location = cleanText(body.location, 160)
  if ('notes' in body) update.notes = cleanText(body.notes, 2000)
  if ('blind' in body) update.blind = body.blind === true
  if ('show_grading' in body) update.show_grading = body.show_grading === true
  if ('share_results' in body) update.share_results = body.share_results === true
  if ('default_locale' in body) update.default_locale = sanitizeLocale(body.default_locale)

  if ('cup_layout' in body) {
    if (!isCupLayout(body.cup_layout)) return fail('Invalid cup layout', 400)
    update.cup_layout = body.cup_layout
  }

  // Adding cups never strands a score; removing them or changing the form could.
  const cups = 'cups_per_sample' in body ? Number(body.cups_per_sample) : session.cups_per_sample
  if (!Number.isInteger(cups) || cups < 1 || cups > MAX_CUPS) return fail(`Cups per sample must be 1 to ${MAX_CUPS}`, 400)
  if (cups < session.cups_per_sample || 'form' in body) {
    const { count, error } = await d.from('calibration_scores').select('id', { count: 'exact', head: true }).eq('session_id', id)
    if (error) throw new Error(error.message)
    if ((count ?? 0) > 0) return fail('Once cuppers have scored, cups can only be added and the cupping form cannot change', 409)
  }
  if (cups !== session.cups_per_sample) update.cups_per_sample = cups
  if ('form' in body) {
    const form = await resolveForm(d, body.form)
    if (!form) return fail('That cupping form or attribute scale could not be used', 400)
    update.form = form
  }

  if ('status' in body) {
    if (!(SESSION_STATUSES as readonly string[]).includes(body.status)) return fail('Invalid status', 400)
    const status = body.status as SessionStatus
    update.status = status
    const stamp = STAMP[status]
    if (stamp && !session[stamp]) update[stamp] = new Date().toISOString()
  }

  if (Object.keys(update).length) {
    const { error } = await d.from('calibration_sessions').update(update).eq('id', id)
    if (error) throw new Error(error.message)
  }

  if ('companies' in body) {
    const incoming = cleanCompanies(body.companies)
    const existing = await loadCompanies(d, id)
    const byName = new Map(existing.map((c) => [c.name.toLowerCase(), c] as const))
    const keep = new Set<string>()
    for (const c of incoming) {
      const match = byName.get(c.name.toLowerCase())
      if (match) {
        keep.add(match.id)
        const { error } = await d.from('calibration_session_companies').update({ role: c.role, company_id: c.company_id, display_order: c.display_order }).eq('id', match.id)
        if (error) throw new Error(error.message)
      } else {
        const { error } = await d.from('calibration_session_companies').insert({ ...c, session_id: id })
        if (error) throw new Error(error.message)
      }
    }
    const gone = existing.filter((c) => !keep.has(c.id)).map((c) => c.id)
    if (gone.length) {
      const { error } = await d.from('calibration_session_companies').delete().in('id', gone)
      if (error) throw new Error(error.message)
    }
  }

  return json({ session: await loadSessionById(d, id), companies: await loadCompanies(d, id) })
})

/** DELETE: soft delete; the QR links stop working. */
export const DELETE = handle('delete session', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const { error } = await d.from('calibration_sessions').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
  return json({ ok: true })
})
