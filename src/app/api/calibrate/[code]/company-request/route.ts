import type { NextRequest } from 'next/server'
import { REQUESTS_PER_SEAT, REQUESTS_PER_SESSION, cleanCompanyRequest } from '@/lib/calibration/company-requests'
import { db, fail, guestFromRequest, handle, json, loadSessionByCode } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string }> }

/**
 * POST { company_name, country, role, contact_name, email, phone }: "Register
 * your company". Anyone with the session's link may send one; with a seat's
 * token it is tied to that cupper. Wolthers staff review it on the session
 * page. The same company and email twice is one request.
 */
export const POST = handle('company request', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  const input = cleanCompanyRequest(await request.json().catch(() => null))
  if (!input.ok) return fail(input.error, 400)
  const me = await guestFromRequest(d, request, session.id)

  const { data: sent, error } = await d
    .from('calibration_company_requests')
    .select('participant_id, company_name, email')
    .eq('session_id', session.id)
  if (error) throw new Error(error.message)
  const rows = sent ?? []
  const same = rows.some((r) => r.email === input.value.email && r.company_name.toLowerCase() === input.value.company_name.toLowerCase())
  if (same) return json({ ok: true })
  if (rows.length >= REQUESTS_PER_SESSION || (me && rows.filter((r) => r.participant_id === me.id).length >= REQUESTS_PER_SEAT)) {
    return fail('too_many', 429)
  }

  const { error: insertError } = await d
    .from('calibration_company_requests')
    .insert({ session_id: session.id, participant_id: me?.id ?? null, ...input.value })
  if (insertError) throw new Error(insertError.message)
  return json({ ok: true }, 201)
})
