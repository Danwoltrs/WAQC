import { NextResponse, type NextRequest } from 'next/server'
import { MAX_FLIGHTS, flightsOf, hasFlights } from '@/lib/calibration/flights'
import { sampleFields } from '@/lib/calibration/sample-fields'
import { db, fail, handle, insertLots, json, loadSamples, loadSessionById, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const MAX_LOTS = 60

/** POST { samples: [...] } or one lot's fields: add lots at the end of the table. */
export const POST = handle('add samples', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Invalid body', 400)

  const list: unknown[] = Array.isArray(body.samples) ? body.samples : [body]
  const fields = list.map(sampleFields).filter((f) => f.name)
  if (fields.length === 0) return fail('Every lot needs a name', 400)

  const existing = await loadSamples(d, id)
  if (existing.length + fields.length > MAX_LOTS) return fail(`A session holds at most ${MAX_LOTS} lots`, 400)
  const start = existing.reduce((m, s) => Math.max(m, s.position), 0)
  // New lots join the last flight; with one flight the database's default does.
  // A locked last flight is finished, so they start the next one.
  const last = Math.max(...flightsOf(existing))
  const flight = session.locked_flights.includes(last) && last < MAX_FLIGHTS ? last + 1 : hasFlights(existing) ? last : null
  const pending = await insertLots(d, fields.map((f, i) => ({ ...f, session_id: id, position: start + i + 1, ...(flight ? { flight } : {}) })))
  if (pending) return fail(pending, 409)
  const samples = await loadSamples(d, id)
  return json({ samples, created: samples.filter((s) => s.position > start).map((s) => s.id) }, 201)
})

/** PUT { order: [sample ids] }: new table order. Must list every lot. */
export const PUT = handle('reorder samples', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const body = await request.json().catch(() => null)
  const order: unknown = body?.order
  const existing = await loadSamples(d, id)
  if (!Array.isArray(order) || order.length !== existing.length || new Set(order).size !== order.length || !existing.every((s) => order.includes(s.id))) {
    return fail('The order must list every lot once', 400)
  }
  const { error } = await d.rpc('calibration_reorder_samples', { p_session: id, p_ids: order })
  if (error) throw new Error(error.message)
  return json({ samples: await loadSamples(d, id) })
})
