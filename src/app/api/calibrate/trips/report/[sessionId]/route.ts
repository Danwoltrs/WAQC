import type { NextRequest } from 'next/server'
import { guestReportPdf } from '@/lib/calibration/guest-pdf'
import { db, fail, handle, isRevealed, loadSessionById } from '@/lib/calibration/server'
import { tripsSecret, verifyReportLink } from '@/lib/calibration/trips-secret'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Ctx = { params: Promise<{ sessionId: string }> }

/**
 * GET ?lang=&exp=&sig=: a trip calibration's guest report PDF, through a link
 * the trips app signed (600 s) after its own access check. Any bad, expired
 * or too-far-ahead link, or a QC without the secret, returns no data.
 */
export const GET = handle('trips report pdf', async (request: NextRequest, { params }: Ctx) => {
  const secret = tripsSecret()
  if (!secret) return fail('Not set up', 503)
  const { sessionId } = await params
  const q = new URL(request.url).searchParams
  const lang = q.get('lang') ?? ''
  const exp = Number(q.get('exp'))
  const sig = q.get('sig') ?? ''
  if (!verifyReportLink({ sessionId, lang, exp, sig }, secret, Math.floor(Date.now() / 1000))) return fail('Forbidden', 403)
  const d = db()
  const session = await loadSessionById(d, sessionId)
  if (!session || !session.trip_plan_item_id) return fail('not_found', 404)
  if (!isRevealed(session)) return fail('not_revealed', 403)
  return guestReportPdf(d, session, lang || null)
})
