import type { NextRequest } from 'next/server'
import { computeResults, db, fail, guestFromRequest, guestSample, handle, isRevealed, json, loadSessionByCode } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string }> }

/**
 * GET: the table's results, once Wolthers reveals them. In a personal
 * calibration cuppers are not named: each phone sees itself ("you"), the
 * Wolthers reference and the company averages. When the table agreed to
 * share, every cupper comes with their name.
 */
export const GET = handle('guest results', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  if (!isRevealed(session)) return fail('not_revealed', 403)
  const me = await guestFromRequest(d, request, session.id)
  const { results, samples, participants } = await computeResults(d, session)
  return json({
    results,
    samples: samples.map((s) => guestSample(s, session)),
    participants: participants.map((p) => ({
      id: p.id,
      name: session.share_results ? p.display_name : null,
      company: p.company_name,
      is_host: p.is_host,
      is_me: p.id === me?.id,
    })),
    me_id: me?.id ?? null,
  })
})
