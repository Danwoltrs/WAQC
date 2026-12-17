import type { NextRequest } from 'next/server'
import { accountFromRequest } from '@/lib/calibration/account'
import {
  db, fail, guestFromRequest, guestSample, guestSession, handle, json, loadCompanies, loadParticipants, loadSamples, loadScores, loadSessionByCode,
  viewerBehindRequest, viewerView,
} from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string }> }

/**
 * GET: what a phone at the table sees. Public: the code in the QR link is the
 * invitation. With the guest's Bearer token it also returns their own scores
 * and who is at the table (names only), so the phone can say who joined.
 * With `?who=1` and no seat yet, it also says who is signed in to WAQC on
 * this phone (their own name and companies), to fill in the join form.
 */
export const GET = handle('guest session', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  const [companies, samples, me, account] = await Promise.all([
    loadCompanies(d, session.id),
    loadSamples(d, session.id),
    guestFromRequest(d, request, session.id),
    accountFromRequest(d, request),
  ])
  const [myScores, cuppers] = me ? await Promise.all([loadScores(d, session.id, me.id), loadParticipants(d, session.id)]) : [[], []]
  const viewer = !me && request.nextUrl.searchParams.get('who') === '1' ? viewerView(await viewerBehindRequest()) : null
  return json({
    session: guestSession(session, companies),
    samples: samples.map((s) => guestSample(s, session)),
    me: me && { ...me, account_id: undefined },
    my_scores: myScores,
    cuppers: cuppers.map((p) => ({ id: p.id, name: p.display_name })),
    account: account && { email: account.email },
    viewer,
  })
})
