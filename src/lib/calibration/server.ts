import { NextResponse, type NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase-server'
import { serviceRoleClient } from '@/lib/supabase-service'
import { accessKindForUser, fetchAccessKind } from '@/lib/auth/access-kind'
import { REQUEST_COLUMNS, toCompanyRequest, type CompanyRequest } from './company-requests'
import { compactFlights, compactedFlight, compactedLocks, currentFlight, flightOf, flightsOf, guestCanSee, isFlight, isLocked, lockedList } from './flights'
import { parseForm } from './forms'
import { LOT_DETAIL_FIELDS } from './sample-fields'
import { buildReport, type CalibrationReport } from './report'
import { keeperOf, samePerson, scoreMoves } from './seats'
import { canonicalSlug, isSessionId, matchSlug, parseSessionSlug } from './slug'
import { buildResults, type Results } from './stats'
import { COMPANY_NAME_MAX, WOLTHERS_COMPANY, withFullNames } from './table-companies'
import { bearerToken, hashToken, normalizeCode } from './tokens'
import { NAME_MAX, isCupLayout, isLocale, type CalibrationSample, type CalibrationSession, type Locale, type Participant, type ScoreRow, type SessionCompany } from './types'
import type { Grading } from './grading'

/**
 * Server plumbing shared by the calibration routes: the staff gate, the guest
 * token, row mapping, and what a guest is allowed to see of a lot.
 */

export type Db = SupabaseClient<any>

export const ACCOUNT_COOKIE = 'wq_cal_account'

export function db(): Db {
  return serviceRoleClient()
}

export function json(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function fail(error: string, status: number): NextResponse {
  return json({ error }, status)
}

export interface StaffCaller {
  userId: string
  name: string | null
  laboratoryId: string | null
}

/** Signed-in WAQC staff, by the same rule as the middleware; otherwise a 401/403 response. */
export async function requireStaff(): Promise<StaffCaller | NextResponse> {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return fail('Unauthorized', 401)
  let kind
  try {
    kind = await fetchAccessKind(supabase as any)
  } catch {
    return fail('Access check failed, please retry', 503)
  }
  if (kind !== 'staff') return fail('Forbidden', 403)
  const { data: profile } = await (supabase as any)
    .from('profiles')
    .select('full_name, laboratory_id')
    .eq('id', user.id)
    .maybeSingle()
  return { userId: user.id, name: profile?.full_name ?? user.email ?? null, laboratoryId: profile?.laboratory_id ?? null }
}

/**
 * Who is signed in to WAQC on the phone that scanned a card, if anyone.
 * Staff: the Wolthers reference only when they are a Q grader (see
 * isReferenceCupper). Portal: a client with QC portal access, and its companies.
 */
export type Viewer =
  | { kind: 'staff'; userId: string; name: string | null; reference: boolean }
  | { kind: 'portal'; userId: string; name: string | null; companies: { id: string; name: string }[] }

/**
 * A staff member who joins is the Wolthers reference only when a Q grader.
 * Being marked a cupper is not enough: staff such as Daniel may cup without
 * being a reference (decided 2026-12-21).
 */
export function isReferenceCupper(p: { is_cupper?: boolean | null; is_q_grader?: boolean | null } | null): boolean {
  return p?.is_q_grader === true
}

export async function viewerBehindRequest(): Promise<Viewer | null> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null
    const d = db()
    const kind = await accessKindForUser(d, user.id)
    if (kind === 'staff') {
      const { data, error } = await d.from('profiles').select('full_name, is_q_grader').eq('id', user.id).maybeSingle()
      if (error) return null
      return { kind: 'staff', userId: user.id, name: cleanText(data?.full_name, NAME_MAX), reference: isReferenceCupper(data) }
    }
    if (kind !== 'external') return null
    const [profile, access] = await Promise.all([
      d.from('user_profiles').select('full_name, status').eq('id', user.id).maybeSingle(),
      d.from('qc_portal_access').select('company_id, companies(id, name, fantasy_name)').eq('user_id', user.id),
    ])
    if (profile.error || access.error || profile.data?.status !== 'active') return null
    const companies = (access.data ?? [])
      .map((r: any) => ({ id: r.company_id as string, name: cleanText(r.companies?.fantasy_name, COMPANY_NAME_MAX) ?? cleanText(r.companies?.name, COMPANY_NAME_MAX) }))
      .filter((c): c is { id: string; name: string } => !!c.name)
      .sort((a, b) => a.name.localeCompare(b.name))
    if (!companies.length) return null
    return { kind: 'portal', userId: user.id, name: cleanText(profile.data?.full_name, NAME_MAX), companies }
  } catch {
    return null
  }
}

/** What the join page may show of the viewer: their own name and companies. */
export function viewerView(v: Viewer | null) {
  if (!v) return null
  return v.kind === 'staff'
    ? { kind: v.kind, name: v.name, companies: [WOLTHERS_COMPANY], reference: v.reference }
    : { kind: v.kind, name: v.name, companies: v.companies.map((c) => c.name), reference: false }
}

/* ---------- row mapping ---------- */

/*
 * Sessions and lots read every column: a database without the latest
 * migration (flights, 20261222000000) still reads, and toSession and
 * toSample keep only the fields the app uses.
 */
const SESSION_COLUMNS = '*'

export const SAMPLE_COLUMNS = '*'

/** The lot columns before migration 20261220000000 added farm, producer and altitude. */
export const SAMPLE_COLUMNS_BEFORE_DETAILS =
  'id, session_id, position, name, origin, region, exporter, reference, variety, process, crop_year, screen, quality, notes, grading'

/** The database has not had migration 20261220000000 (farm, producer, altitude) yet. */
export function missingLotDetails(error: { message?: string } | null | undefined): boolean {
  const m = error?.message ?? ''
  return /\b(farm|producer|altitude)\b/.test(m) && /does not exist|schema cache/i.test(m)
}

export const LOT_DETAILS_PENDING = 'Farm, producer and altitude can be saved once the database is updated (migration 20261220000000).'

/**
 * Lots as rows to write, without farm, producer and altitude for a database
 * not yet migrated; null when one of them holds something that would be lost.
 */
export function withoutLotDetails<R extends Record<string, unknown>>(rows: R[], { lossy = false } = {}): R[] | null {
  if (!lossy && rows.some((r) => LOT_DETAIL_FIELDS.some((k) => r[k] != null))) return null
  return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !(LOT_DETAIL_FIELDS as readonly string[]).includes(k))) as R)
}

/**
 * Insert lots, falling back to the columns before migration 20261220000000
 * while it has not run. Returns what to tell the user when farm, producer or
 * altitude could not be kept: then nothing is written, or with `lossy` the
 * lots are written without them.
 */
export async function insertLots(d: Db, rows: Record<string, unknown>[], { lossy = false } = {}): Promise<string | null> {
  const { error } = await d.from('calibration_samples').insert(rows)
  if (!error) return null
  if (!missingLotDetails(error)) throw new Error(error.message)
  const bare = withoutLotDetails(rows, { lossy })
  if (!bare) return LOT_DETAILS_PENDING
  const { error: again } = await d.from('calibration_samples').insert(bare)
  if (again) throw new Error(again.message)
  return withoutLotDetails(rows) ? null : LOT_DETAILS_PENDING
}

export const PARTICIPANT_COLUMNS =
  'id, session_id, display_name, company_name, session_company_id, is_host, locale, preference_order, preference_note, joined_at, last_seen_at, account_id, removed_at'

/**
 * Every column of a score: a database without migration 20261221000000
 * (cooled_notes) still reads, and toScore keeps the fields the app uses.
 */
export const SCORE_COLUMNS = '*'

/** The database has not had migration 20261221000000 (cooled_notes) yet. */
export function missingCooledNotes(error: { message?: string } | null | undefined): boolean {
  const m = error?.message ?? ''
  return /\bcooled_notes\b/.test(m) && /does not exist|schema cache|could not find/i.test(m)
}

export function toSession(row: any): CalibrationSession | null {
  const form = parseForm(row?.form)
  if (!row || !form) return null
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    session_date: row.session_date,
    location: row.location ?? null,
    laboratory_id: row.laboratory_id ?? null,
    status: row.status,
    blind: !!row.blind,
    cups_per_sample: row.cups_per_sample,
    cup_layout: isCupLayout(row.cup_layout) ? row.cup_layout : 'row',
    form,
    show_grading: !!row.show_grading,
    share_results: !!row.share_results,
    default_locale: isLocale(row.default_locale) ? row.default_locale : 'en',
    notes: row.notes ?? null,
    active_flight: isFlight(row.active_flight) ? row.active_flight : 1,
    locked_flights: lockedList(row.locked_flights),
    created_at: row.created_at,
    opened_at: row.opened_at ?? null,
    revealed_at: row.revealed_at ?? null,
    closed_at: row.closed_at ?? null,
    trip_id: row.trip_id ?? null,
    trip_plan_item_id: row.trip_plan_item_id ?? null,
  }
}

export function toSample(row: any): CalibrationSample {
  return {
    id: row.id,
    position: row.position,
    flight: flightOf(row),
    name: row.name,
    farm: row.farm ?? null,
    producer: row.producer ?? null,
    origin: row.origin ?? null,
    region: row.region ?? null,
    exporter: row.exporter ?? null,
    reference: row.reference ?? null,
    variety: row.variety ?? null,
    process: row.process ?? null,
    crop_year: row.crop_year ?? null,
    altitude: row.altitude ?? null,
    screen: row.screen ?? null,
    quality: row.quality ?? null,
    notes: row.notes ?? null,
    grading: (row.grading as Grading | null) ?? null,
  }
}

export function toParticipant(row: any): Participant {
  return {
    id: row.id,
    display_name: row.display_name,
    company_name: row.company_name ?? null,
    session_company_id: row.session_company_id ?? null,
    is_host: !!row.is_host,
    locale: isLocale(row.locale) ? row.locale : 'en',
    preference_order: Array.isArray(row.preference_order) ? row.preference_order : [],
    preference_note: row.preference_note ?? null,
    joined_at: row.joined_at,
    last_seen_at: row.last_seen_at,
    has_account: !!row.account_id,
  }
}

export function toScore(row: any): ScoreRow {
  return {
    sample_id: row.sample_id,
    participant_id: row.participant_id,
    attributes: row.attributes && typeof row.attributes === 'object' ? row.attributes : {},
    total: row.total === null || row.total === undefined ? null : Number(row.total),
    cup_defects: Array.isArray(row.cup_defects) ? row.cup_defects : [],
    descriptors: Array.isArray(row.descriptors) ? row.descriptors : [],
    notes: row.notes ?? null,
    cooled_notes: row.cooled_notes ?? null,
    updated_at: row.updated_at,
  }
}

/* ---------- loading ---------- */

export async function loadSessionById(d: Db, id: string): Promise<CalibrationSession | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data, error } = await d.from('calibration_sessions').select(SESSION_COLUMNS).eq('id', id).is('deleted_at', null).maybeSingle()
  if (error) throw new Error(`calibration session read failed: ${error.message}`)
  return toSession(data)
}

/** Live sessions on a day, oldest first: the ones a title-and-date address picks among. */
async function sessionsOn(d: Db, date: string): Promise<any[]> {
  const { data, error } = await d
    .from('calibration_sessions')
    .select(SESSION_COLUMNS)
    .eq('session_date', date)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
  if (error) throw new Error(`calibration sessions read failed: ${error.message}`)
  return data ?? []
}

/**
 * A session by its id or by its title and date ("rich-2026-12-18", see
 * slug.ts), with the address to show for it.
 */
export async function loadSessionByRef(d: Db, ref: string): Promise<{ session: CalibrationSession; slug: string } | null> {
  if (isSessionId(ref)) {
    const session = await loadSessionById(d, ref)
    if (!session) return null
    return { session, slug: canonicalSlug(await sessionsOn(d, session.session_date), session) }
  }
  const parsed = parseSessionSlug(ref)
  if (!parsed) return null
  const rows = await sessionsOn(d, parsed.date)
  const session = toSession(matchSlug(rows, ref))
  return session ? { session, slug: canonicalSlug(rows, session) } : null
}

export async function loadSessionByCode(d: Db, rawCode: string): Promise<CalibrationSession | null> {
  const code = normalizeCode(rawCode)
  if (!code) return null
  const { data, error } = await d.from('calibration_sessions').select(SESSION_COLUMNS).eq('code', code).is('deleted_at', null).maybeSingle()
  if (error) throw new Error(`calibration session read failed: ${error.message}`)
  return toSession(data)
}

export async function loadCompanies(d: Db, sessionId: string): Promise<SessionCompany[]> {
  const { data, error } = await d
    .from('calibration_session_companies')
    .select('id, company_id, name, role, display_order')
    .eq('session_id', sessionId)
    .order('display_order')
  if (error) throw new Error(`calibration companies read failed: ${error.message}`)
  return (data ?? []) as SessionCompany[]
}

/**
 * The companies at the table under their full registered names, for the
 * report. If the register cannot be read, the names as stored.
 */
async function companiesInFull(d: Db, companies: SessionCompany[]): Promise<SessionCompany[]> {
  const ids = [...new Set(companies.flatMap((c) => (c.company_id ? [c.company_id] : [])))]
  if (!ids.length) return withFullNames(companies, [])
  const { data, error } = await d.from('companies').select('id, name').in('id', ids)
  if (error) console.error('[calibration] company register read failed:', error.message)
  return withFullNames(companies, error ? [] : (data ?? []))
}

/** The session's "Register your company" requests, oldest first. */
export async function loadCompanyRequests(d: Db, sessionId: string): Promise<CompanyRequest[]> {
  const { data, error } = await d.from('calibration_company_requests').select(REQUEST_COLUMNS).eq('session_id', sessionId).order('created_at')
  if (error) {
    // The session page still opens if the table is missing or unreadable.
    console.error('[calibration] company requests read failed:', error.message)
    return []
  }
  return (data ?? []).map(toCompanyRequest)
}

export async function loadSamples(d: Db, sessionId: string): Promise<CalibrationSample[]> {
  const read = (columns: string) => d.from('calibration_samples').select(columns).eq('session_id', sessionId).order('position')
  let { data, error } = await read(SAMPLE_COLUMNS)
  if (missingLotDetails(error)) ({ data, error } = await read(SAMPLE_COLUMNS_BEFORE_DETAILS))
  if (error) throw new Error(`calibration samples read failed: ${error.message}`)
  return (data ?? []).map(toSample)
}

export async function loadParticipants(d: Db, sessionId: string): Promise<Participant[]> {
  const { data, error } = await d
    .from('calibration_participants')
    .select(PARTICIPANT_COLUMNS)
    .eq('session_id', sessionId)
    .is('removed_at', null)
    .order('joined_at')
  if (error) throw new Error(`calibration participants read failed: ${error.message}`)
  return (data ?? []).map(toParticipant)
}

export async function loadScores(d: Db, sessionId: string, participantId?: string): Promise<ScoreRow[]> {
  let q = d.from('calibration_scores').select(SCORE_COLUMNS).eq('session_id', sessionId)
  if (participantId) q = q.eq('participant_id', participantId)
  const { data, error } = await q
  if (error) throw new Error(`calibration scores read failed: ${error.message}`)
  return (data ?? []).map(toScore)
}

export async function computeResults(d: Db, session: CalibrationSession): Promise<{ results: Results; samples: CalibrationSample[]; participants: Participant[] }> {
  const [samples, participants, scores] = await Promise.all([loadSamples(d, session.id), loadParticipants(d, session.id), loadScores(d, session.id)])
  const results = buildResults({
    form: session.form,
    cups: session.cups_per_sample,
    samples: samples.map((s) => ({ id: s.id, position: s.position, flight: s.flight })),
    participants: participants.map((p) => ({ id: p.id, company: p.company_name, is_host: p.is_host, preference_order: p.preference_order })),
    scores,
  })
  return { results, samples, participants }
}

/** The report (TV and PDF): every note with its cupper, flavors and defects by name, the ranking. */
export async function loadReport(d: Db, session: CalibrationSession): Promise<CalibrationReport> {
  const [companies, samples, participants, scores] = await Promise.all([
    loadCompanies(d, session.id), loadSamples(d, session.id), loadParticipants(d, session.id), loadScores(d, session.id),
  ])
  const results = buildResults({
    form: session.form,
    cups: session.cups_per_sample,
    samples: samples.map((s) => ({ id: s.id, position: s.position, flight: s.flight })),
    participants: participants.map((p) => ({ id: p.id, company: p.company_name, is_host: p.is_host, preference_order: p.preference_order })),
    scores,
  })
  return buildReport({ session, companies: await companiesInFull(d, companies), samples, participants, scores, results })
}

/* ---------- guests ---------- */

export interface Account {
  id: string
  email: string
  token_id: string
}

/** The signed-in guest account behind the request's cookie, if the cookie is live. */
export async function accountFromRequest(d: Db, request: NextRequest): Promise<Account | null> {
  const token = request.cookies.get(ACCOUNT_COOKIE)?.value
  if (!token || token.length < 20 || token.length > 200) return null
  const { data } = await d
    .from('calibration_account_tokens')
    .select('id, account_id, email, expires_at, used_at')
    .eq('token_hash', hashToken(token))
    .eq('kind', 'session')
    .maybeSingle()
  if (!data || !data.account_id || data.used_at || new Date(data.expires_at).getTime() < Date.now()) return null
  return { id: data.account_id, email: data.email, token_id: data.id }
}

/**
 * The guest behind a request, in this session: the participant whose token
 * is in `Authorization: Bearer` (the device that took the seat, or one added
 * to it since), or else the signed-in account's own seat at this table (the
 * guest reopening a past cupping from their history on another phone).
 */
export async function guestFromRequest(d: Db, request: NextRequest, sessionId: string): Promise<(Participant & { account_id: string | null }) | null> {
  const token = bearerToken(request.headers.get('authorization'))
  let row: any = null
  if (token) {
    const hash = hashToken(token)
    const { data, error } = await d
      .from('calibration_participants')
      .select(PARTICIPANT_COLUMNS)
      .eq('token_hash', hash)
      .eq('session_id', sessionId)
      .is('removed_at', null)
      .maybeSingle()
    if (!error) row = data
    if (!row) row = await seatByDevice(d, sessionId, hash)
  }
  if (!row) {
    const account = await accountFromRequest(d, request)
    if (account) {
      const { data } = await d
        .from('calibration_participants')
        .select(PARTICIPANT_COLUMNS)
        .eq('account_id', account.id)
        .eq('session_id', sessionId)
        .is('removed_at', null)
        .order('joined_at', { ascending: false })
        .limit(1)
      row = data?.[0] ?? null
    }
  }
  if (!row) return null
  // Last seen, at most once a minute: the live screen shows who is still at the table.
  if (Date.now() - new Date(row.last_seen_at).getTime() > 60_000) {
    void d.from('calibration_participants').update({ last_seen_at: new Date().toISOString() }).eq('id', row.id).then(undefined, () => {})
  }
  return { ...toParticipant(row), account_id: row.account_id ?? null }
}

/* ---------- seats: one per person, on any device (seats.ts) ---------- */

type SeatRow = Record<string, any> & { id: string; joined_at: string; account_id: string | null }

/** A seat from a device added to it (calibration_participant_tokens). */
async function seatByDevice(d: Db, sessionId: string, hash: string): Promise<SeatRow | null> {
  const { data: link, error } = await d.from('calibration_participant_tokens').select('participant_id').eq('token_hash', hash).maybeSingle()
  if (error || !link) return null
  const { data } = await d
    .from('calibration_participants')
    .select(PARTICIPANT_COLUMNS)
    .eq('id', link.participant_id)
    .eq('session_id', sessionId)
    .is('removed_at', null)
    .maybeSingle()
  return (data as SeatRow | null) ?? null
}

/** Gives one more device a token on a seat. False when it could not be stored. */
export async function addSeatDevice(d: Db, participantId: string, token: string): Promise<boolean> {
  const { error } = await d.from('calibration_participant_tokens').insert({ token_hash: hashToken(token), participant_id: participantId })
  if (error) console.error('[calibration] adding a device to a seat failed:', error.message)
  return !error
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Seats at this table matching `filter`, oldest first. Asks for the seat's
 * WAQC user too; before that column exists (migration
 * 20261219000000_calibration_seat_devices) it reads without it.
 */
async function seatsWhere(d: Db, sessionId: string, columns: string, filter: (q: any, withUser: boolean) => any): Promise<SeatRow[]> {
  const read = (withUser: boolean) =>
    filter(d.from('calibration_participants').select(withUser ? `${columns}, user_id` : columns).eq('session_id', sessionId).is('removed_at', null), withUser).order('joined_at')
  let res = await read(true)
  if (res.error) res = await read(false)
  if (res.error) throw new Error(`calibration seats read failed: ${res.error.message}`)
  return (res.data ?? []) as SeatRow[]
}

/** The seat a signed-in WAQC user already has at this table, if any. */
export async function seatOfUser(d: Db, sessionId: string, userId: string): Promise<SeatRow | null> {
  if (!UUID.test(userId)) return null
  const seats = await seatsWhere(d, sessionId, PARTICIPANT_COLUMNS, (q, withUser) => (withUser ? q.or(`user_id.eq.${userId},profile_id.eq.${userId}`) : q.eq('profile_id', userId)))
  return seats[0] ?? null
}

/** The seat a guest account already has at this table, if any. */
export async function seatOfAccount(d: Db, sessionId: string, accountId: string): Promise<SeatRow | null> {
  const seats = await seatsWhere(d, sessionId, PARTICIPANT_COLUMNS, (q) => q.eq('account_id', accountId))
  return seats[0] ?? null
}

/**
 * A guest's seat by name and company, for someone back on another device
 * without an account: same name, same company, and a seat no login or
 * account holds (those are found by signing in) and not the reference.
 */
export async function seatByName(d: Db, sessionId: string, name: string, company: { id: string | null; name: string }): Promise<{ seat: SeatRow; scored: number } | null> {
  const seats = await seatsWhere(d, sessionId, `${PARTICIPANT_COLUMNS}, profile_id`, (q) => q)
  const seat = seats.find(
    (s) =>
      !s.is_host && !s.profile_id && !s.account_id && !s.user_id &&
      samePerson(s.display_name, name) &&
      ((company.id !== null && s.session_company_id === company.id) || samePerson(s.company_name, company.name)),
  )
  if (!seat) return null
  const { count } = await d.from('calibration_scores').select('id', { count: 'exact', head: true }).eq('participant_id', seat.id)
  return { seat, scored: count ?? 0 }
}

/**
 * One person, one seat: the seats a WAQC login or a guest account took at
 * this table on different devices fold into the one with the most lots
 * scored. Their scores move over (on a lot both scored, the later save
 * wins), their devices follow, and the emptied seats leave the table.
 * Returns the seat to use, which may be another than `seatId`.
 */
export async function consolidateSeat(d: Db, sessionId: string, seatId: string): Promise<string> {
  const owner = (await seatsWhere(d, sessionId, 'id, profile_id, account_id', (q) => q.eq('id', seatId)))[0]
  if (!owner) return seatId
  const keys = [
    owner.user_id ? `user_id.eq.${owner.user_id}` : null,
    owner.profile_id ? `profile_id.eq.${owner.profile_id}` : null,
    owner.account_id ? `account_id.eq.${owner.account_id}` : null,
  ].filter(Boolean)
  if (!keys.length) return seatId
  const seats = await seatsWhere(d, sessionId, 'id, joined_at, profile_id, account_id, token_hash, preference_order, preference_note', (q, withUser) => {
    const any = withUser ? keys : keys.filter((k) => !k!.startsWith('user_id'))
    return any.length ? q.or(any.join(',')) : q.eq('id', seatId)
  })
  if (seats.length < 2) return seatId

  const { data: rows, error } = await d.from('calibration_scores').select('id, participant_id, sample_id, updated_at').in('participant_id', seats.map((s) => s.id))
  if (error) throw new Error(`calibration scores read failed: ${error.message}`)
  const scores = (rows ?? []) as { id: string; participant_id: string; sample_id: string; updated_at: string }[]
  const scored = new Map<string, number>()
  for (const r of scores) scored.set(r.participant_id, (scored.get(r.participant_id) ?? 0) + 1)
  const keep = keeperOf(seats, scored)

  for (const other of seats.filter((s) => s.id !== keep.id)) {
    // Devices first: if they cannot follow, the seat stays as it is.
    const { error: moved } = await d.from('calibration_participant_tokens').update({ participant_id: keep.id }).eq('participant_id', other.id)
    const { error: added } = moved ? { error: moved } : await d.from('calibration_participant_tokens').upsert({ token_hash: other.token_hash, participant_id: keep.id })
    if (added) {
      console.error('[calibration] merging seats skipped, devices could not move:', added.message)
      return seatId
    }
    const mine = scores.filter((r) => r.participant_id === keep.id)
    const theirs = scores.filter((r) => r.participant_id === other.id)
    const { move, drop } = scoreMoves(mine, theirs)
    if (drop.length) {
      const { error: e } = await d.from('calibration_scores').delete().in('id', drop)
      if (e) throw new Error(`calibration seat merge failed: ${e.message}`)
    }
    if (move.length) {
      const { error: e } = await d.from('calibration_scores').update({ participant_id: keep.id }).in('id', move)
      if (e) throw new Error(`calibration seat merge failed: ${e.message}`)
    }
    for (const r of scores) if (move.includes(r.id)) r.participant_id = keep.id
    // The kept seat takes over the ranking if it had none, and every login or account behind the other.
    const carry: Record<string, unknown> = {}
    if (!keep.preference_order?.length && other.preference_order?.length) {
      carry.preference_order = other.preference_order
      carry.preference_note = keep.preference_note ?? other.preference_note
    }
    for (const k of ['profile_id', 'account_id', 'user_id'] as const) if (k in other && other[k] && !keep[k]) carry[k] = other[k]
    if (Object.keys(carry).length) {
      const { error: e } = await d.from('calibration_participants').update(carry).eq('id', keep.id)
      if (e) throw new Error(`calibration seat merge failed: ${e.message}`)
      Object.assign(keep, carry)
    }
    await d.from('calibration_participants').update({ removed_at: new Date().toISOString() }).eq('id', other.id)
  }
  return keep.id
}

/** A seat as the guest routes return it. */
export async function loadSeat(d: Db, sessionId: string, seatId: string): Promise<(Participant & { account_id: string | null }) | null> {
  const { data } = await d.from('calibration_participants').select(PARTICIPANT_COLUMNS).eq('id', seatId).eq('session_id', sessionId).is('removed_at', null).maybeSingle()
  return data ? { ...toParticipant(data), account_id: (data as any).account_id ?? null } : null
}

export const isRevealed = (s: CalibrationSession) => s.status === 'revealed' || s.status === 'closed'
export const acceptsScores = (s: CalibrationSession) => s.status === 'open' || s.status === 'revealed'

/**
 * A lot as a guest may see it. Blind until reveal: only the number. The green
 * grading shows once revealed, or before that when the session shows it and
 * is not blind (grading done with the guests looking).
 */
export function guestSample(s: CalibrationSample, session: CalibrationSession): CalibrationSample & { hidden: boolean } {
  const revealed = isRevealed(session)
  const hidden = session.blind && !revealed
  const showGrading = revealed || (session.show_grading && !session.blind)
  if (hidden) {
    return {
      id: s.id, position: s.position, flight: s.flight, name: '', farm: null, producer: null, origin: null, region: null, exporter: null, reference: null,
      variety: null, process: null, crop_year: null, altitude: null, screen: null, quality: null, notes: null, grading: null, hidden: true,
    }
  }
  return { ...s, grading: showGrading ? s.grading : null, hidden: false }
}

/**
 * Flights renumbered 1, 2, 3 after lots left one, and the flight on the table
 * kept to the same lots (or the one before, when it emptied). Nothing to do
 * while every lot is in flight 1, so a database before flights is untouched.
 */
export async function closeFlightGaps(d: Db, session: CalibrationSession, lots: CalibrationSample[]): Promise<number> {
  const byFlight = new Map<number, string[]>()
  for (const [sid, f] of compactFlights(lots)) byFlight.set(f, [...(byFlight.get(f) ?? []), sid])
  for (const [flight, ids] of byFlight) {
    const { error } = await d.from('calibration_samples').update({ flight }).in('id', ids).eq('session_id', session.id)
    if (error) throw new Error(error.message)
  }
  const active = compactedFlight(lots, session.active_flight)
  const locked = compactedLocks(lots, session.locked_flights)
  const update: Record<string, unknown> = {}
  if (active !== session.active_flight) update.active_flight = active
  if (locked.join() !== session.locked_flights.join()) update.locked_flights = locked
  if (Object.keys(update).length) {
    const { error } = await d.from('calibration_sessions').update(update).eq('id', session.id)
    if (error) throw new Error(error.message)
  }
  return active
}

/**
 * The lots a guest sees: the flight on the table and the ones before it
 * (still theirs to change); every lot once revealed.
 */
export function guestLots<T extends CalibrationSample>(samples: T[], session: CalibrationSession): T[] {
  if (isRevealed(session)) return samples
  const active = currentFlight(samples, session.active_flight)
  return samples.filter((s) => guestCanSee(s, active))
}

/** The lot's flight is locked: its scores and ranking are final. */
export const lockedLot = (session: CalibrationSession, s: { flight?: number | null }): boolean => isLocked(session.locked_flights, s)

/** The public view of a session: no lab id, no internal notes. */
export function guestSession(s: CalibrationSession, companies: SessionCompany[], samples: CalibrationSample[] = []) {
  return {
    code: s.code,
    title: s.title,
    session_date: s.session_date,
    location: s.location,
    status: s.status,
    blind: s.blind,
    cups_per_sample: s.cups_per_sample,
    cup_layout: s.cup_layout,
    share_results: s.share_results,
    default_locale: s.default_locale,
    active_flight: currentFlight(samples, s.active_flight),
    locked_flights: s.locked_flights.filter((f) => flightsOf(samples).includes(f)),
    form: s.form,
    companies: companies.map((c) => ({ id: c.id, name: c.name, role: c.role })),
  }
}

export function sanitizeLocale(v: unknown, fallback: Locale = 'en'): Locale {
  return isLocale(v) ? v : fallback
}

export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

/** The site origin for links that leave the app (emails). */
export function siteOrigin(request: NextRequest): string {
  return process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
}

/** Wrap a handler: unexpected errors become a logged 500, never a stack trace. */
export function handle<A extends unknown[]>(label: string, fn: (...args: A) => Promise<NextResponse>) {
  return async (...args: A): Promise<NextResponse> => {
    try {
      return await fn(...args)
    } catch (e) {
      console.error(`[calibration] ${label} failed:`, e)
      return fail('Something went wrong', 500)
    }
  }
}
