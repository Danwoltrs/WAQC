import type { NextRequest } from 'next/server'
import { accountFromRequest } from '@/lib/calibration/account'
import { newToken } from '@/lib/calibration/tokens'
import {
  addSeatDevice, consolidateSeat, db, fail, guestFromRequest, guestLots, guestSample, guestSession, handle, json, loadCompanies, loadParticipants, loadSamples, loadScores,
  loadSeat, loadSessionByCode, seatOfAccount, seatOfUser, viewerBehindRequest, viewerView,
} from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string }> }

/**
 * GET: what a phone at the table sees. Public: the code in the QR link is the
 * invitation. With the guest's Bearer token it also returns their own scores
 * and who is at the table (names only), so the phone can say who joined.
 * With `?who=1` and no seat yet, it also says who is signed in to WAQC on
 * this phone (their own name and companies), to fill in the join form; one
 * who already has a seat here, from another device, gets it back with a
 * `token` for this one.
 *
 * A guest signed in to their calibration account gets their seat back the
 * same way, on any device: their cuppings list opens each one as theirs.
 *
 * Seats the same person took on different devices fold into one here, so a
 * cupper back on another phone finds every score they gave.
 */
export const GET = handle('guest session', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  const [companies, samples, seat, account] = await Promise.all([
    loadCompanies(d, session.id),
    loadSamples(d, session.id),
    guestFromRequest(d, request, session.id),
    accountFromRequest(d, request),
  ])
  let me = seat
  let token: string | null = null
  const signedIn = !me && request.nextUrl.searchParams.get('who') === '1' ? await viewerBehindRequest() : null
  if (!me && account) {
    const own = await seatOfAccount(d, session.id, account.id)
    const fresh = own ? newToken() : null
    if (own && fresh && (await addSeatDevice(d, own.id, fresh))) {
      token = fresh
      me = await loadSeat(d, session.id, own.id)
    }
  }
  if (!me && signedIn) {
    const own = await seatOfUser(d, session.id, signedIn.userId)
    const fresh = own ? newToken() : null
    if (own && fresh && (await addSeatDevice(d, own.id, fresh))) {
      token = fresh
      me = await loadSeat(d, session.id, own.id)
    }
  }
  if (me) {
    const kept = await consolidateSeat(d, session.id, me.id)
    if (kept !== me.id) me = await loadSeat(d, session.id, kept)
  }
  const [myScores, cuppers] = me ? await Promise.all([loadScores(d, session.id, me.id), loadParticipants(d, session.id)]) : [[], []]
  const viewer = !me ? viewerView(signedIn) : null
  return json({
    token,
    session: guestSession(session, companies, samples),
    samples: guestLots(samples, session).map((s) => guestSample(s, session)),
    me: me && { ...me, account_id: undefined },
    my_scores: myScores,
    cuppers: cuppers.map((p) => ({ id: p.id, name: p.display_name })),
    account: account && { email: account.email },
    viewer,
  })
})
