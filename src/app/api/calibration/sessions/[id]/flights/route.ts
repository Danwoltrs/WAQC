import { NextResponse, type NextRequest } from 'next/server'
import { MAX_FLIGHTS, flightOf, flightsOf, isFlight } from '@/lib/calibration/flights'
import { closeFlightGaps, db, fail, handle, isRevealed, json, loadSamples, loadSessionById, requireStaff, type Db } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const PENDING = 'Flights need the database update first (migration 20261222000000).'
const LOCKS_PENDING = 'Locking flights needs the database update first (migration 20261223000000).'

/** The database has not had migration 20261222000000 (flights) or 20261223000000 (locks) yet. */
const missingFlights = (error: { message?: string } | null | undefined) =>
  /\b(flight|active_flight|locked_flights)\b/.test(error?.message ?? '') && /does not exist|schema cache|could not find/i.test(error?.message ?? '')

async function setActive(d: Db, id: string, flight: number) {
  return d.from('calibration_sessions').update({ active_flight: flight }).eq('id', id)
}

/**
 * POST { samples: [ids], flight: n | "new" }: move lots to a flight (a new one
 * goes after the last). Flights left empty close up, so they stay 1, 2, 3.
 * Lot numbers do not change. Once the results are revealed (or the session
 * closed) the flights are final: the report and every ranking stand on them.
 */
export const POST = handle('move lots to a flight', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  if (isRevealed(session)) return fail('The flights are final once the results are revealed. Hide the results first to move lots.', 409)
  const body = await request.json().catch(() => null)
  const lots = await loadSamples(d, id)
  const ids: unknown = body?.samples
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((x) => typeof x === 'string' && lots.some((s) => s.id === x))) {
    return fail('Pick the lots to move', 400)
  }
  const last = Math.max(...flightsOf(lots))
  const to = body?.flight === 'new' ? last + 1 : body?.flight
  if (!isFlight(to) || to > last + 1) return fail(`Pick a flight from 1 to ${Math.min(last + 1, MAX_FLIGHTS)}`, 400)
  // A locked flight's lots and scores are final: nothing moves in or out.
  const locked = [to, ...lots.filter((s) => ids.includes(s.id)).map(flightOf)].find((f) => session.locked_flights.includes(f))
  if (locked) return fail(`Flight ${locked} is locked. Unlock it first.`, 409)

  const { error } = await d.from('calibration_samples').update({ flight: to }).in('id', ids as string[]).eq('session_id', id)
  if (missingFlights(error)) return fail(PENDING, 409)
  if (error) throw new Error(error.message)
  // Flights left empty close up; the flight on the table follows its lots.
  const active = await closeFlightGaps(d, session, await loadSamples(d, id))
  return json({ samples: await loadSamples(d, id), active_flight: active })
})

/** PUT { active: n }: the flight on the table now. Guests see it and the ones before it. */
export const PUT = handle('set the active flight', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const body = await request.json().catch(() => null)
  const lots = await loadSamples(d, id)
  const active = body?.active
  if (!isFlight(active) || !flightsOf(lots).includes(active)) return fail('No such flight', 400)
  const { error } = await setActive(d, id, active)
  if (missingFlights(error)) return fail(PENDING, 409)
  if (error) throw new Error(error.message)
  return json({ active_flight: active })
})

/**
 * PATCH { flight: n, locked: boolean }: lock a flight once it is cupped, so
 * its scores and ranking are final, or open it again.
 */
export const PATCH = handle('lock a flight', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const body = await request.json().catch(() => null)
  const flight = body?.flight
  if (!isFlight(flight) || !flightsOf(await loadSamples(d, id)).includes(flight)) return fail('No such flight', 400)
  if (typeof body?.locked !== 'boolean') return fail('Say whether the flight is locked', 400)
  const others = session.locked_flights.filter((f) => f !== flight)
  const locked_flights = body.locked ? [...others, flight].sort((a, b) => a - b) : others
  const { error } = await d.from('calibration_sessions').update({ locked_flights }).eq('id', id)
  if (missingFlights(error)) return fail(LOCKS_PENDING, 409)
  if (error) throw new Error(error.message)
  return json({ locked_flights })
})
