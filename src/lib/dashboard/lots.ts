/**
 * What the main page counts, and how. Pure: rows in, numbers out.
 *
 * The unit is the physical LOT. A lot covering three contracts is three sample
 * rows (the lab unit and its contract rows, `lab_source_sample_id`) and three
 * certificates, and counts once. Client reports count certificates, so their
 * totals can be higher.
 */
import { isAwaitingGrading } from '@/lib/cupping/awaiting-grading'
import { classifyRejection, type RejectionReasonKey } from '@/lib/reports/rejection-reasons'
import { sampleLabelText, shownCertificateNumber, type SampleLabelSource } from '@/lib/sample-reference'
import { carriesVerdict } from '@/lib/sample-verdict'

export type OpenStage = 'assign' | 'cup' | 'grade'

const DECIDED_STATUS = new Set(['approved', 'rejected', 'sent_to_clients'])
const DECIDED_STAGE = new Set(['certified', 'rejected'])

/** Where an undecided lot is; null once decided. An older or unknown stage waits under 'assign', so no lot is hidden. */
export function openStage(s: { status: string | null; workflow_stage: string | null }): OpenStage | null {
  if (DECIDED_STATUS.has(s.status ?? '') || DECIDED_STAGE.has(s.workflow_stage ?? '')) return null
  if (s.workflow_stage === 'analysis') return 'cup'
  return isAwaitingGrading(s) ? 'grade' : 'assign'
}

export function nextStep(stage: OpenStage, cups: { done: number; assigned: number }): string {
  if (stage === 'assign') return 'Assign cuppers'
  if (stage === 'grade') return 'Finish grading'
  return cups.assigned > 0 ? `Cupping, ${cups.done} of ${cups.assigned} done` : 'Cupping'
}

/** Certificate number, else the lot's own identifier, else its contract. Never the SAN- number. */
export function lotLabel(
  s: SampleLabelSource & { wolthers_contract_nr?: string | null; buyer_contract_nr?: string | null },
): string {
  return sampleLabelText(s, '') || s.wolthers_contract_nr?.trim() || s.buyer_contract_nr?.trim() || 'No reference'
}

/** A lab unit, or one of its contract rows. */
export interface LotMember {
  id: string
  labSourceId: string | null
  laboratoryId: string | null
  createdAt: string
  sampleType: string | null
  clientId: string | null
  clientName: string | null
  sellerName: string | null
  quality: string | null
  /** This contract's whole quantity in 60 kg bags. */
  bags60: number | null
  label: string
  wolthersNr: string | null
}

export interface LotCertificate {
  sampleId: string
  number: string | null
  createdAt: string
  isRejected: boolean
  violations: string[]
}

export interface DecidedLot {
  lotId: string
  /** The sample whose certificate the row opens. */
  certificateSampleId: string
  laboratoryId: string | null
  sampleType: string | null
  clientId: string | null
  clientName: string | null
  sellerName: string | null
  quality: string | null
  label: string
  receivedAt: string
  /** When the lot's FIRST certificate was issued. */
  decidedAt: string
  rejected: boolean
  /** The worst reason, on a rejected lot. */
  reason: RejectionReasonKey | null
  /** Every reason the lot failed, worst first; empty when approved. */
  reasons: RejectionReasonKey[]
  bags: number
  contracts: string[]
}

const byInstant = (a: string, b: string) => Date.parse(a) - Date.parse(b)

/**
 * One entry per lot that has a certificate. Pass every live contract row and
 * every certificate of the lots: the date is the first certificate's, so a
 * contract added weeks later does not decide the lot a second time.
 */
export function buildDecidedLots(members: LotMember[], certificates: LotCertificate[]): DecidedLot[] {
  const lots = new Map<string, LotMember[]>()
  for (const m of members) {
    const key = m.labSourceId ?? m.id
    lots.set(key, [...(lots.get(key) ?? []), m])
  }
  const certsBySample = new Map<string, LotCertificate[]>()
  for (const c of certificates) certsBySample.set(c.sampleId, [...(certsBySample.get(c.sampleId) ?? []), c])

  const out: DecidedLot[] = []
  for (const [lotId, rows] of lots) {
    // The lab unit speaks for the lot; when it is gone, its oldest contract row does.
    const unit = rows.find((r) => r.id === lotId) ?? [...rows].sort((a, b) => byInstant(a.createdAt, b.createdAt))[0]
    if (!carriesVerdict(unit.sampleType)) continue
    const certs = rows.flatMap((r) => certsBySample.get(r.id) ?? []).sort((a, b) => byInstant(a.createdAt, b.createdAt))
    if (certs.length === 0) continue
    // The newest certificate of the lab unit carries the lot's verdict.
    const verdict = certs.filter((c) => c.sampleId === unit.id).at(-1) ?? certs[0]
    const reasons = verdict.isRejected ? classifyRejection(verdict.violations).reasons : []
    out.push({
      lotId,
      certificateSampleId: verdict.sampleId,
      laboratoryId: unit.laboratoryId,
      sampleType: unit.sampleType,
      clientId: unit.clientId,
      clientName: unit.clientName,
      sellerName: unit.sellerName,
      quality: unit.quality,
      label: shownCertificateNumber(verdict.number) ?? unit.label,
      receivedAt: unit.createdAt,
      decidedAt: certs[0].createdAt,
      rejected: verdict.isRejected,
      reason: reasons[0] ?? null,
      reasons,
      bags: rows.reduce((n, r) => n + (r.bags60 ?? 0), 0),
      contracts: [...new Set(rows.map((r) => r.wolthersNr?.trim()).filter((v): v is string => !!v))],
    })
  }
  return out
}

/**
 * Rejected PSS lots still waiting for a new sample: at least one of their
 * Wolthers contracts has no PSS lot taken in after them. A lot with no
 * Wolthers contract is left out, since nothing can be matched to it.
 */
export function rejectedWithoutNewSample(
  rejected: DecidedLot[],
  laterPss: Array<{ lotId: string; createdAt: string; wolthersNr: string | null }>,
): DecidedLot[] {
  return rejected.filter(
    (lot) =>
      lot.rejected &&
      lot.sampleType?.toLowerCase() === 'pss' &&
      lot.contracts.some(
        (nr) => !laterPss.some((p) => p.lotId !== lot.lotId && p.wolthersNr?.trim() === nr && byInstant(p.createdAt, lot.receivedAt) > 0),
      ),
  )
}

export interface Outcome {
  decided: number
  approved: number
  rejected: number
  /** 0-100, rounded; null when nothing was decided. */
  approvalRate: number | null
  /** Days from arrival to first certificate, the middle value, one decimal. */
  medianDays: number | null
}

export function outcomeOfLots(lots: DecidedLot[]): Outcome {
  const rejected = lots.filter((l) => l.rejected).length
  const days = lots.map((l) => Math.max(0, byInstant(l.decidedAt, l.receivedAt)) / 86_400_000).sort((a, b) => a - b)
  const mid = Math.floor(days.length / 2)
  const median = days.length === 0 ? null : days.length % 2 ? days[mid] : (days[mid - 1] + days[mid]) / 2
  return {
    decided: lots.length,
    approved: lots.length - rejected,
    rejected,
    approvalRate: lots.length === 0 ? null : Math.round(((lots.length - rejected) / lots.length) * 100),
    medianDays: median === null ? null : Math.round(median * 10) / 10,
  }
}
