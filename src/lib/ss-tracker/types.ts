export type SsTab = 'ask' | 'waiting' | 'check' | 'pickups' | 'send' | 'done'
export type RequestKind = 'stuffing' | 'send_ss'
export type NextStep = 'collect' | 'send'
export type FinishReason = 'received' | 'closed' | 'contract_cancelled' | 'leg_cancelled' | 'sailed_without_ss' | 'no_ss_received'
export interface PssHistoryItem { certificateNumber: string | null; rejected: boolean; cuppedOn: string | null; decidedOn: string | null; reason: string | null }
export interface RequestLogItem { kind: RequestKind; nth: number; sentAt: string; sentByName: string | null; to: string[]; viaPssEmail: boolean }
export type EventKind = 'stuffing_set' | 'next_set' | 'closed' | 'reopened' | 'ss_matched'
/** One change made on a row by hand (ss_events), as the drawer's history shows it. A match names no SS. */
export type EventLogItem = { at: string; byName: string | null } & (
  | { kind: 'stuffing_set'; date: string; time: string | null; place: string | null }
  | { kind: 'next_set'; next: NextStep | null }
  | { kind: 'closed'; reason: string | null }
  | { kind: 'reopened' }
  | { kind: 'ss_matched' }
)
export interface StuffingFact { date: string; time: string | null; place: string | null; source: 'typed' | 'reply' | 'paste'; confirmedByName: string | null; confirmedAt: string }
export interface SsRow {
  rowKey: string; contractKey: string; shipmentId: string | null; pssSampleId: string; laboratoryId: string | null
  legIndex: number | null; legCount: number | null; linkedToSys: boolean
  shipMonth: string | null            // 'YYYY-MM' when known, else the raw PSS text
  contractLabel: string               // Wolthers nr, else the client's contract nr
  clientId: string | null; clientName: string; clientRef: string | null; sellerRef: string | null
  quality: string | null; shipperId: string | null; shipperName: string; bags: number | null
  containersExpected: number; ssReceived: number; ssRejected: number
  containerNumbers: string[]
  vessel: string | null; etd: string | null; etdActual: boolean; booking: string | null
  milestone: string | null; milestoneAt: string | null; logisticsAskedOn: string | null
  otherLegs: { rowKey: string; legIndex: number; etd: string | null; vessel: string | null }[]
  pss: PssHistoryItem[]; approvedOnNth: number
  stuffing: StuffingFact | null; nextStep: NextStep | null
  requests: RequestLogItem[]; nextNth: Record<RequestKind, number>
  events: EventLogItem[]               // the changes made by hand, newest first
  tab: SsTab; finished: FinishReason | null; finishedOn: string | null; closedReason: string | null
  stateKey: string | null             // the ss_tracker_rows key the row's state came from: its own, an earlier one, or none
}
export const LAUNCH_DATE = '2026-11-01'
export const DONE_DAYS = 30
export const NO_LEG_GRACE_DAYS = 60
export const LOGISTICS_ASK_DAYS = 14
export const SHIPS_SOON_DAYS = 21
