import type { NextRequest } from 'next/server'
import { normalizeEmail } from '@/lib/calibration/account'
import { forGuest } from '@/lib/calibration/report'
import { sendReportEmail } from '@/lib/calibration/report-email'
import { renderReportPdf } from '@/lib/calibration/report-pdf'
import { db, fail, guestFromRequest, handle, isRevealed, json, loadReport, loadSessionByCode, sanitizeLocale } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'
// A cold server fetches the Chinese and Japanese fonts before the first render.
export const maxDuration = 60

type Ctx = { params: Promise<{ code: string }> }

/** One email a minute per seat. */
const COOLDOWN_MS = 60_000

/**
 * POST { email, lang }: email this guest their report PDF, the same as the
 * download, once the results are out. The seat keeps the address, so a
 * calibration account opened later with that email finds this cupping.
 */
export const POST = handle('guest report email', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  if (!isRevealed(session)) return fail('not_revealed', 403)
  const me = await guestFromRequest(d, request, session.id)
  if (!me) return fail('unauthorized', 401)
  const body = await request.json().catch(() => null)
  const to = normalizeEmail(body?.email)
  if (!to) return fail('invalid_email', 400)

  // Take the seat's send slot first, so two taps send one email.
  const since = new Date(Date.now() - COOLDOWN_MS).toISOString()
  const { data: claimed, error } = await d
    .from('calibration_participants')
    .update({ report_emailed_at: new Date().toISOString() })
    .eq('id', me.id)
    .or(`report_emailed_at.is.null,report_emailed_at.lt."${since}"`)
    .select('id')
  if (error) throw new Error(error.message)
  if (!claimed?.length) return fail('too_soon', 429)

  const locale = sanitizeLocale(body?.lang, sanitizeLocale(session.default_locale))
  const report = forGuest(await loadReport(d, session), me.id, { names: session.share_results })
  const pdf = await renderReportPdf(report, { locale, showNames: session.share_results, showLots: true })
  const sent = await sendReportEmail({ to, locale, session, pdf })
  if (!sent.ok) {
    console.error('[calibration] report email failed:', sent.error)
    // The slot back, so the guest can try again at once.
    await d.from('calibration_participants').update({ report_emailed_at: null }).eq('id', me.id)
    return fail('send_failed', 502)
  }
  // Best effort: before migration 20261224000000 the seat has no column for it.
  const { error: kept } = await d.from('calibration_participants').update({ report_email: to }).eq('id', me.id)
  if (kept && !/report_email/.test(kept.message)) console.error('[calibration] keeping the report email failed:', kept.message)
  return json({ ok: true })
})
