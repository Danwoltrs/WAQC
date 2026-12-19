import type { AgreementRow } from './agreement'
import { attributeRows, withReader, type AttributeRow } from './attributes'
import type { Results } from './stats'
import { flightOf } from './flights'
import { standingsOf, type Standings } from './standings'
import type { CalibrationSample, CalibrationSession, Participant, ScoreRow, SessionCompany } from './types'

/**
 * The calibration report the Wolthers team puts on the TV, and every cupper
 * downloads as a PDF in their own language: what the table found, in words.
 * Per lot the aromas and flavors and the defects by name (with how many
 * cuppers named each), every cupper's own notes, the attributes (the table's
 * radar in a personal calibration, every cupper against the reference when
 * the table agreed to share) and the green grading when Wolthers graded the
 * lot, and the cups as they stood with the defects each was rejected for and
 * at what intensity; then the preferred lots with the comments left on the
 * ranking.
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

/** A cupper at the table: the rows of the attributes grid. */
export interface ReportPerson {
  id: string
  /** Empty on a guest's copy of a personal calibration. */
  name: string
  company: string | null
  is_host: boolean
  /** Set on the guest copy only: the reader. */
  is_me?: boolean
}

export interface ReportLot {
  sample: CalibrationSample
  /** Cuppers who scored the lot at all: the dots on each flavor row. */
  scored_by: number
  /** Flavors named, most cuppers first, with who named them (ids only). */
  descriptors: (AgreementRow & { by: string[] })[]
  /** The form's scored attributes, every cupper's value (ids only). */
  attributes: AttributeRow[]
  /** Defect names with how many cuppers marked each. */
  defects: { defect: string; cuppers: number }[]
  /** Every cup in table order: how many cuppers rejected it, for what, each cupper's intensity and who gave it (ids). */
  cups: { cup: number; flagged: number; defects: { defect: string; count: number; intensities: number[]; by?: string[] }[] }[]
  notes: ReportNote[]
  /** What each cupper noticed as the cup cooled, apart from their notes. */
  cooled: ReportNote[]
}

export interface CalibrationReport {
  session: CalibrationSession
  companies: SessionCompany[]
  cuppers: number
  /** Everyone at the table, guests by company then name, the Wolthers reference last. */
  people: ReportPerson[]
  lots: ReportLot[]
  /** Lots ranked, by flight, then most preferred first; each flight ranked on its own. */
  ranking: { sample_id: string; flight: number; points: number; first_votes: number }[]
  voters: number
  /** Per flight, in order: how many ranked its lots. One entry for a session in one flight. */
  flights: { flight: number; voters: number }[]
  ranking_notes: ReportNote[]
  /** Every lot's totals and every cupper's distance from the table: the close of the report. */
  standings?: Standings
}

/** A lot in the whole session's ranking: `share` of the most its flight could give it, 0 to 1. */
export interface OverallRank {
  sample_id: string
  flight: number
  points: number
  first_votes: number
  share: number
  /** 1 for the first; lots tied on share and first choices share a place (1, 1, 3). */
  place: number
}

/**
 * The whole session's ranking, from the flights' own. A flight of N lots
 * gives its first N points, so a big flight hands out more than a small one:
 * each lot counts as its points over the most its flight could give it
 * (every voter of the flight putting it first), and flights of any size sit
 * on one scale. Ties go to the lot more of its flight's voters put first;
 * lots tied on both share a place.
 */
export function overallRanking(report: { lots: { sample: { flight?: number | null } }[] } & Pick<CalibrationReport, 'ranking' | 'flights'>): OverallRank[] {
  const size = new Map<number, number>()
  for (const l of report.lots) size.set(flightOf(l.sample), (size.get(flightOf(l.sample)) ?? 0) + 1)
  const voters = new Map(report.flights.map((f) => [f.flight, f.voters] as const))
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-9
  const sorted = report.ranking
    .map((r) => {
      const n = voters.get(r.flight) ?? 0
      const most = (size.get(r.flight) ?? 0) * n
      return { ...r, share: most > 0 ? Math.min(1, r.points / most) : 0, firsts: n > 0 ? r.first_votes / n : 0 }
    })
    .sort((a, b) => b.share - a.share || b.firsts - a.firsts || a.flight - b.flight)
  const out: OverallRank[] = []
  sorted.forEach(({ firsts, ...r }, k) => {
    const prev = sorted[k - 1]
    const tied = prev && same(prev.share, r.share) && same(prev.firsts, firsts)
    out.push({ ...r, place: tied ? out[k - 1].place : k + 1 })
  })
  return out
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
    const mine = scores.filter((s) => s.sample_id === sample.id)
    const written = (text: (s: ScoreRow) => string | null | undefined) =>
      mine
        .map((s) => note(s.participant_id, text(s)))
        .filter((n): n is ReportNote => n !== null)
        .sort(noteOrder)
    const notes = written((s) => s.notes)
    const cooled = written((s) => s.cooled_notes)
    return {
      sample,
      scored_by: st?.scored_by ?? 0,
      descriptors: (st?.descriptors ?? [])
        .map((d) => ({ ...d, hosts: d.by.filter((id) => hostIds.has(id)).length, me: false }))
        .sort((a, b) => b.count - a.count || b.hosts - a.hosts || a.key.localeCompare(b.key)),
      attributes: attributeRows(session.form, st?.attributes ?? [], hostIds, null),
      defects: (st?.defects ?? []).map((d) => ({ defect: d.defect, cuppers: d.participants })),
      cups: st?.cups.length
        ? st.cups.map((c) => ({ cup: c.cup, flagged: c.flagged, defects: c.defects.map((d) => ({ defect: d.defect, count: d.count, intensities: d.intensities, by: d.by })) }))
        : Array.from({ length: session.cups_per_sample }, (_, k) => ({ cup: k + 1, flagged: 0, defects: [] })),
      notes,
      cooled,
    }
  })

  return {
    session,
    companies,
    cuppers: participants.length,
    people: participants
      .map((p) => ({ id: p.id, name: p.display_name, company: p.company_name, is_host: p.is_host }))
      .sort(noteOrder),
    lots,
    ranking: results.ranking.filter((r) => r.points > 0).map((r) => ({ sample_id: r.sample_id, flight: r.flight, points: r.points, first_votes: r.first_votes })),
    voters: results.voters,
    flights: results.flights,
    ranking_notes: participants
      .map((p) => note(p.id, p.preference_note))
      .filter((n): n is ReportNote => n !== null)
      .sort(noteOrder),
    standings: standingsOf(results),
  }
}

/**
 * The copy a guest downloads. In a personal calibration guests never see each
 * other's names (the guest results name only companies), so every name is
 * dropped here, before anything renders: notes keep the company, the reader's
 * own are marked, the Wolthers notes stay the reference. When the table agreed
 * to share (`names`), the names stay.
 */
export function forGuest(report: CalibrationReport, meId: string | null, { names = false }: { names?: boolean } = {}): CalibrationReport {
  const strip = (n: ReportNote): ReportNote => ({ ...n, name: names ? n.name : '', is_me: meId !== null && n.participant_id === meId })
  return {
    ...report,
    people: report.people.map((p) => ({ ...p, name: names ? p.name : '', is_me: meId !== null && p.id === meId })),
    lots: report.lots.map((l) => ({
      ...l,
      notes: l.notes.map(strip),
      cooled: l.cooled.map(strip),
      descriptors: l.descriptors.map((d) => ({ ...d, me: meId !== null && d.by.includes(meId) })),
      attributes: withReader(l.attributes, meId),
    })),
    ranking_notes: report.ranking_notes.map(strip),
  }
}
