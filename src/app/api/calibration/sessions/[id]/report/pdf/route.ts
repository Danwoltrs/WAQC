import { NextResponse, type NextRequest } from 'next/server'
import { reportPdfResponse } from '@/lib/calibration/report-pdf'
import { db, fail, handle, isRevealed, loadReport, loadSessionById, requireStaff, sanitizeLocale } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'
// A cold server fetches the Chinese and Japanese fonts before the first render.
export const maxDuration = 60

type Ctx = { params: Promise<{ id: string }> }

/**
 * GET ?lang=en|pt|zh|ja&names=0|1&lots=0|1: the TV report as a PDF, staff
 * only. Names and lot names follow the presenter's toggles (names on shows
 * every cupper's scores, as on the TV); a blind table keeps its lot names off
 * until the reveal unless lots=1 asks for them.
 */
export const GET = handle('calibration report pdf', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const q = request.nextUrl.searchParams
  const flag = (k: string, fallback: boolean) => (q.has(k) ? q.get(k) === '1' : fallback)
  const names = flag('names', session.share_results)
  return reportPdfResponse(await loadReport(d, session), {
    locale: sanitizeLocale(q.get('lang'), sanitizeLocale(session.default_locale)),
    showNames: names,
    everyCupper: names,
    showLots: flag('lots', !(session.blind && !isRevealed(session))),
  })
})
