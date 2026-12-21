import { NextResponse, type NextRequest } from 'next/server'
import { newSessionCode } from '@/lib/calibration/tokens'
import { cleanText, db, fail, handle, insertLots, json, requireStaff, sanitizeLocale, toSession } from '@/lib/calibration/server'
import { MAX_CUPS, isCupLayout } from '@/lib/calibration/types'
import { sampleFields } from '@/lib/calibration/sample-fields'
import { canonicalSlug } from '@/lib/calibration/slug'
import { cleanCompanies, resolveForm } from '@/lib/calibration/session-input'
import { isTripVisit } from '@/lib/calibration/trip-link'

export const dynamic = 'force-dynamic'

/** GET: every calibration session, newest first, with lot and cupper counts and its title-and-date address. */
export const GET = handle('list sessions', async () => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const d = db()
  const { data, error } = await d
    .from('calibration_sessions')
    .select('id, code, title, session_date, location, laboratory_id, status, blind, cups_per_sample, cup_layout, form, show_grading, share_results, default_locale, notes, created_at, opened_at, revealed_at, closed_at, calibration_samples(count), calibration_participants(count), calibration_session_companies(name, role, display_order)')
    .is('deleted_at', null)
    .order('session_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  // the plain address goes to the oldest of same-titled sessions on a day
  const oldestFirst = [...(data ?? [])].sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)))
  const sessions = (data ?? []).map((row: any) => {
    const s = toSession(row)
    return s && {
      ...s,
      slug: canonicalSlug(oldestFirst, s),
      sample_count: row.calibration_samples?.[0]?.count ?? 0,
      participant_count: row.calibration_participants?.[0]?.count ?? 0,
      companies: [...(row.calibration_session_companies ?? [])].sort((a: any, b: any) => a.display_order - b.display_order).map((c: any) => ({ name: c.name, role: c.role })),
    }
  }).filter(Boolean)
  return json({ sessions })
})

/** POST: create a session, its companies and (optionally) its first lots. */
export const POST = handle('create session', async (request: NextRequest) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Invalid body', 400)

  const title = cleanText(body.title, 160)
  if (!title) return fail('A title is required', 400)
  const date = typeof body.session_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.session_date) ? body.session_date : new Date().toISOString().slice(0, 10)
  const cups = Number(body.cups_per_sample ?? 5)
  if (!Number.isInteger(cups) || cups < 1 || cups > MAX_CUPS) return fail(`Cups per sample must be 1 to ${MAX_CUPS}`, 400)

  const d = db()
  const form = await resolveForm(d, body.form)
  if (!form) return fail('That cupping form or attribute scale could not be used', 400)

  const hasTrip = body.trip_id != null || body.trip_plan_item_id != null
  if (hasTrip && (typeof body.trip_id !== 'string' || typeof body.trip_plan_item_id !== 'string' || !(await isTripVisit(d, body.trip_id, body.trip_plan_item_id)))) {
    return fail('That trip visit could not be found', 400)
  }

  let session: any = null
  for (let attempt = 0; attempt < 4 && !session; attempt++) {
    const { data, error } = await d
      .from('calibration_sessions')
      .insert({
        code: newSessionCode(),
        title,
        session_date: date,
        location: cleanText(body.location, 160),
        laboratory_id: typeof body.laboratory_id === 'string' && body.laboratory_id ? body.laboratory_id : staff.laboratoryId,
        status: 'draft',
        blind: body.blind === true,
        cups_per_sample: cups,
        cup_layout: isCupLayout(body.cup_layout) ? body.cup_layout : 'row',
        form,
        show_grading: body.show_grading === true,
        share_results: body.share_results === true,
        default_locale: sanitizeLocale(body.default_locale),
        notes: cleanText(body.notes, 2000),
        created_by: staff.userId,
        trip_id: hasTrip ? body.trip_id : null,
        trip_plan_item_id: hasTrip ? body.trip_plan_item_id : null,
      })
      .select('id')
      .single()
    if (!error) session = data
    else if (!/duplicate key/i.test(error.message)) throw new Error(error.message)
  }
  if (!session) throw new Error('Could not mint a unique session code')

  const companies = cleanCompanies(body.companies)
  if (companies.length) {
    const { error } = await d.from('calibration_session_companies').insert(companies.map((c) => ({ ...c, session_id: session.id })))
    if (error) throw new Error(error.message)
  }

  const samples = Array.isArray(body.samples) ? body.samples.slice(0, 60) : []
  const rows = samples
    .map((raw: unknown, i: number) => {
      const f = sampleFields(raw)
      return f.name ? { ...f, session_id: session.id, position: i + 1 } : null
    })
    .filter(Boolean)
  if (rows.length) {
    // The session and its lots stand either way; farm, producer and altitude wait for the migration
    const pending = await insertLots(d, rows, { lossy: true })
    if (pending) return json({ id: session.id, warning: pending }, 201)
  }

  return json({ id: session.id }, 201)
})
