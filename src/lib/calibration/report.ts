import type { AgreementRow } from './agreement'
import { attributeRows, withReader, type AttributeRow } from './attributes'
import type { Results } from './stats'
import type { CalibrationSample, CalibrationSession, Participant, ScoreRow, SessionCompany } from './types'

/**
 * The calibration report the Wolthers team puts on the TV, and every cupper
 * downloads as a PDF in their own language: what the table found, in words. Per lot the aromas and flavors and the defects by name
 * (with how many cuppers named each), the attributes as a radar of the table's
 * averages beside a dot per cupper, and every cupper's own notes; then the
 * preferred lots with the comments left on the ranking. No names on the dots
 * and no defect intensities.
 */

export interface ReportNote {
  participant_id: string
  name: string
  company: string | null
  is_host: boolean
  /** Set on the guest copy only: the note is the reader's own. */
  is_me?: boolean
  text: string
}

export interface ReportLot {
  sample: CalibrationSample
  /** Cuppers who scored the lot at all: the dots on each flavor row. */
  scored_by: number
  /** Flavors named, most cuppers first, with who named them (ids only). */
  descriptors: (AgreementRow & { by: string[] })[]
  /** The form's scored attributes, every cupper's value (ids only). */
  attributes: AttributeRow[]
  /** Defect names with how many cuppers marked each; no intensities. */
  defects: { defect: string; cuppers: number }[]
  notes: ReportNote[]
}

export interface CalibrationReport {
  session: CalibrationSession
  companies: SessionCompany[]
  cuppers: number
  lots: ReportLot[]
  ranking: { sample_id: string; points: number; first_votes: number }[]
  voters: number
  ranking_notes: ReportNote[]
}

/**
 * Guests first, grouped by company and then by name, the Wolthers reference
 * last: the table speaks, and the reference closes each lot.
 */
export function noteOrder(a: Pick<ReportNote, 'name' | 'company' | 'is_host'>, b: Pick<ReportNote, 'name' | 'company' | 'is_host'>): number {
  if (a.is_host !== b.is_host) return a.is_host ? 1 : -1
  return (a.company ?? '￿').localeCompare(b.company ?? '￿') || a.name.localeCompare(b.name)
}

export function buildReport(input: {
  session: CalibrationSession
  companies: SessionCompany[]
  samples: CalibrationSample[]
  participants: Participant[]
  scores: ScoreRow[]
  results: Results
}): CalibrationReport {
  const { session, companies, samples, participants, scores, results } = input
  const people = new Map(participants.map((p) => [p.id, p] as const))
  const hostIds = new Set(participants.filter((p) => p.is_host).map((p) => p.id))
  const stats = new Map(results.samples.map((s) => [s.sample_id, s] as const))
  const note = (participantId: string, text: string | null | undefined): ReportNote | null => {
    const p = people.get(participantId)
    const body = text?.trim()
    if (!p || !body) return null
    return { participant_id: p.id, name: p.display_name, company: p.company_name, is_host: p.is_host, text: body }
  }

  const lots: ReportLot[] = samples.map((sample) => {
    const st = stats.get(sample.id)
    const notes = scores
      .filter((s) => s.sample_id === sample.id)
      .map((s) => note(s.participant_id, s.notes))
      .filter((n): n is ReportNote => n !== null)
      .sort(noteOrder)
    return {
      sample,
      scored_by: st?.scored_by ?? 0,
      descriptors: (st?.descriptors ?? [])
        .map((d) => ({ ...d, hosts: d.by.filter((id) => hostIds.has(id)).length, me: false }))
        .sort((a, b) => b.count - a.count || b.hosts - a.hosts || a.key.localeCompare(b.key)),
      attributes: attributeRows(session.form, st?.attributes ?? [], hostIds, null),
      defects: (st?.defects ?? []).map((d) => ({ defect: d.defect, cuppers: d.participants })),
      notes,
    }
  })

  return {
    session,
    companies,
    cuppers: participants.length,
    lots,
    ranking: results.ranking.filter((r) => r.points > 0).map((r) => ({ sample_id: r.sample_id, points: r.points, first_votes: r.first_votes })),
    voters: results.voters,
    ranking_notes: participants
      .map((p) => note(p.id, p.preference_note))
      .filter((n): n is ReportNote => n !== null)
      .sort(noteOrder),
  }
}

/**
 * The copy a guest downloads. Guests never see each other's names (the guest
 * results name only companies), so every name is dropped here, before
 * anything renders: notes keep the company, the reader's own are marked, the
 * Wolthers notes stay the reference.
 */
export function forGuest(report: CalibrationReport, meId: string | null): CalibrationReport {
  const strip = (n: ReportNote): ReportNote => ({ ...n, name: '', is_me: meId !== null && n.participant_id === meId })
  return {
    ...report,
    lots: report.lots.map((l) => ({
      ...l,
      notes: l.notes.map(strip),
      descriptors: l.descriptors.map((d) => ({ ...d, me: meId !== null && d.by.includes(meId) })),
      attributes: withReader(l.attributes, meId),
    })),
    ranking_notes: report.ranking_notes.map(strip),
  }
}

/**
 * Split a lot's notes over slides. A note costs its estimated lines at
 * `perLine` characters plus one for the name under it; the first slide shares
 * the screen with the flavors and defects, the ones after it are notes only.
 * Every slide takes at least one note, so a very long note still shows (the
 * slide then shrinks its text to fit).
 */
export function chunkNotes<T extends { text: string }>(
  notes: T[],
  first = { budget: 18, perLine: 48 },
  rest = { budget: 40, perLine: 56 },
): T[][] {
  const out: T[][] = []
  let cur: T[] = []
  let used = 0
  const cost = (n: T) => Math.max(1, Math.ceil(textWidth(n.text) / (out.length === 0 ? first : rest).perLine)) + 1
  for (const n of notes) {
    if (cur.length && used + cost(n) > (out.length === 0 ? first : rest).budget) {
      out.push(cur)
      cur = []
      used = 0
    }
    cur.push(n)
    used += cost(n)
  }
  if (cur.length || out.length === 0) out.push(cur)
  return out
}

/** Characters with CJK counted double: a CJK glyph is about two Latin letters wide. */
function textWidth(s: string): number {
  let w = 0
  for (const ch of s) w += /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 2 : 1
  return w
}
