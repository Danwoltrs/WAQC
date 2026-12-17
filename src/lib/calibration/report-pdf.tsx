import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { NextResponse } from 'next/server'
import { renderToBuffer } from '@react-pdf/renderer'
import { CalibrationReportDocument } from '@/components/pdf/calibration-report'
import { registerReportFonts, reportFontFamily } from '@/components/pdf/calibration-report-fonts'
import { t, type Locale } from './i18n'
import type { CalibrationReport } from './report'

/** Server only: renders the report PDF, as a download or an email attachment. */

let logo: string | null | undefined

function logoDataUri(): string | null {
  if (logo !== undefined) return logo
  try {
    logo = `data:image/png;base64,${fs.readFileSync(path.join(process.cwd(), 'public/logos/wolthers-logo-green.png')).toString('base64')}`
  } catch (e) {
    console.error('[calibration] report logo missing:', e)
    logo = null
  }
  return logo
}

/** "Brazil Calibration · June" → "brazil-calibration-june"; ASCII for the plain filename. */
function asciiSlug(s: string): string {
  return s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

export function reportFilename(report: CalibrationReport, locale: Locale): { ascii: string; utf8: string } {
  const slug = asciiSlug(report.session.title)
  return {
    ascii: `${slug ? `${slug}-` : ''}calibration-report-${locale}.pdf`,
    utf8: `${report.session.title} · ${t(locale, 'report_title')}.pdf`.replace(/[\\/:*?"<>|]+/g, ' '),
  }
}

type PdfOptions = { locale: Locale; showNames: boolean; showLots: boolean }

/** The report as PDF bytes and its file names. */
export async function renderReportPdf(report: CalibrationReport, opts: PdfOptions): Promise<{ buffer: Buffer; name: { ascii: string; utf8: string } }> {
  registerReportFonts()
  const fontFamily = reportFontFamily(opts.locale, JSON.stringify(report))
  const buffer = await renderToBuffer(
    <CalibrationReportDocument
      report={report}
      locale={opts.locale}
      fontFamily={fontFamily}
      showNames={opts.showNames}
      showLots={opts.showLots}
      logo={logoDataUri()}
    />,
  )
  return { buffer, name: reportFilename(report, opts.locale) }
}

export async function reportPdfResponse(report: CalibrationReport, opts: PdfOptions): Promise<NextResponse> {
  const { buffer, name } = await renderReportPdf(report, opts)
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${name.ascii}"; filename*=UTF-8''${encodeURIComponent(name.utf8)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
