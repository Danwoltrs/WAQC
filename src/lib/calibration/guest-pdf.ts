import type { NextResponse } from 'next/server'
import { forGuest } from './report'
import { reportPdfResponse } from './report-pdf'
import { loadReport, sanitizeLocale, type Db } from './server'
import type { CalibrationSession } from './types'

/**
 * The guest copy of a session's report PDF: companies, not cuppers, unless the
 * table agreed to share; lots and label photos shown. The caller has already
 * checked who may read it and that the results are revealed.
 */
export async function guestReportPdf(d: Db, session: CalibrationSession, lang: string | null): Promise<NextResponse> {
  return reportPdfResponse(forGuest(await loadReport(d, session), null, { names: session.share_results }), {
    locale: sanitizeLocale(lang, sanitizeLocale(session.default_locale)),
    showNames: session.share_results,
    showLots: true,
  })
}
