import type { NextRequest } from 'next/server'
import { accountFromRequest } from '@/lib/calibration/account'
import { forGuest } from '@/lib/calibration/report'
import { reportPdfResponse } from '@/lib/calibration/report-pdf'
import { db, fail, guestFromRequest, handle, isRevealed, loadReport, loadSessionByCode, sanitizeLocale, seatOfAccount } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'
// A cold server fetches the Chinese and Japanese fonts before the first render.
export const maxDuration = 60

type Ctx = { params: Promise<{ code: string }> }

/**
 * GET ?lang=en|pt|zh|ja: the report the room saw on the TV, as a PDF in the
 * reader's language, once Wolthers reveals the results. Like the guest
 * results it names companies, not cuppers, unless the table agreed to share;
 * with the guest's token, or their calibration account, the reader's own
 * notes and scores are marked.
 */
export const GET = handle('guest report pdf', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  if (!isRevealed(session)) return fail('not_revealed', 403)
  let me: { id: string } | null = await guestFromRequest(d, request, session.id)
  if (!me) {
    const account = await accountFromRequest(d, request)
    me = account ? await seatOfAccount(d, session.id, account.id) : null
  }
  return reportPdfResponse(forGuest(await loadReport(d, session), me?.id ?? null, { names: session.share_results }), {
    locale: sanitizeLocale(request.nextUrl.searchParams.get('lang'), sanitizeLocale(session.default_locale)),
    showNames: session.share_results,
    showLots: true,
  })
})
