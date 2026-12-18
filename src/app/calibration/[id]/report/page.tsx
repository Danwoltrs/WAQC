'use client'

import { use } from 'react'
import { TvReport } from '@/components/calibration/report/tv-report'

/**
 * The calibration report for the TV: full screen, no app chrome. Staff only
 * (middleware). Addressed by the session's title and date
 * (/calibration/rich-2026-12-18/report); its id still works.
 */
export default function CalibrationReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <TvReport sessionRef={id} />
}
