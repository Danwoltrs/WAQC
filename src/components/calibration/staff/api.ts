'use client'

import type { CompanyRequest } from '@/lib/calibration/company-requests'
import type { Grading } from '@/lib/calibration/grading'
import type { AttributeWithScale } from '@/types/cupping-templates'
import type { Results } from '@/lib/calibration/stats'
import type { TripLink } from '@/lib/calibration/trip-link'
import type { CalibrationSample, CalibrationSession, CompanyRole, Participant, SessionCompany } from '@/lib/calibration/types'

/** fetch + JSON for the staff calibration API; errors carry the server's message. */
export async function staffApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const res = await fetch(path, { ...init, headers, cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`)
  return data as T
}

export interface SessionListItem extends CalibrationSession {
  /** The session's title-and-date address ("rich-2026-12-18"). */
  slug?: string
  sample_count: number
  participant_count: number
  companies: { name: string; role: CompanyRole }[]
}

export interface ParticipantProgress {
  participant_id: string
  complete: number
  started: number
  cups_flagged: number
  ranked: number
}

export interface SessionDetail {
  session: CalibrationSession
  /** The session's title-and-date address ("rich-2026-12-18"). */
  slug?: string
  companies: SessionCompany[]
  samples: CalibrationSample[]
  participants: Participant[]
  progress: ParticipantProgress[]
  per_sample: { sample_id: string; complete: number; started: number }[]
  score_count: number
  company_requests?: CompanyRequest[]
  /** The trip visit this session was started from, when there is one. */
  trip?: TripLink | null
}

export interface StaffResults {
  session: CalibrationSession
  results: Results
  samples: CalibrationSample[]
  participants: { id: string; name: string; company: string | null; is_host: boolean }[]
}

export interface FormChoice {
  source: 'builtin' | 'quality_template'
  source_id: string
  name: string
  /** Each attribute with the form's own scale. */
  attributes: AttributeWithScale[]
  defects: string[]
}

export interface CompanyDraft {
  company_id: string | null
  name: string
  role: CompanyRole
}

export type GradingDraft = Grading

/** The guest link a card's QR opens. */
export function guestUrl(code: string, position?: number): string {
  const origin = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')
  return `${origin}/calibrate/${code}${position ? `?s=${position}` : ''}`
}
