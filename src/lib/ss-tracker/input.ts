// src/lib/ss-tracker/input.ts
// What the tracker loader reads from the database, in the shapes the pure row derivation consumes.
// Types only. No shape carries the internal sample number (samples.tracking_number).
import type { EventKind } from './types'

export interface PssIn {
  id: string; contract_id: string | null; client_id: string | null; laboratory_id: string | null; seller_id: string | null; exporter_id: string | null
  buyer_contract_nr: string | null; qc_client_contract_nr: string | null; wolthers_contract_nr: string | null; seller_contract_nr: string | null
  quality_description: string | null; bag_count: number | null; container_count: number | null; shipment_month: string | null; created_at: string
  seller_requests: { stuffing?: boolean; ssPerContainer?: boolean } | null
  /** The lab unit a sibling contract row points at (one sample per contract); its cupping lives there. */
  lab_source_sample_id?: string | null
  /** The quality's name as QC Samples shows it: the sample's own quality name, else its client quality's name. */
  quality_name?: string | null
}
export interface SsIn { id: string; contract_id: string | null; client_id: string | null; linked_pss_sample_id: string | null; buyer_contract_nr: string | null; qc_client_contract_nr: string | null; wolthers_contract_nr: string | null; container_nr: string | null; created_at: string }
export interface CertIn { sample_id: string; certificate_number: string | null; is_rejected: boolean; issued_at: string | null; violations: string[] }
export interface ContractIn { id: string; contract_number: string | null; buyer_reference: string | null; seller_reference: string | null; quality_description: string | null; volume_bags: number | null; shipment_period_start: string | null; cancelled_at: string | null; shipper_id: string | null; seller_id: string | null }
export interface LegIn { id: string; contract_id: string; vessel_name: string | null; booking_number: string | null; etd: string | null; etd_actual: string | null; transport_milestone: string | null; transport_milestone_at: string | null; load_status: string | null; ss_required: boolean; container_numbers: string[] }
export interface StateIn { row_key: string; stuffing_date: string | null; stuffing_time: string | null; stuffing_place: string | null; stuffing_source: 'typed' | 'reply' | 'paste' | null; confirmed_by_name: string | null; confirmed_at: string | null; next_step: 'collect' | 'send' | null; closed_reason: string | null; closed_at: string | null; kept_open_at: string | null }
export interface RequestIn { row_key: string; kind: 'stuffing' | 'send_ss'; nth: number; sent_at: string; sent_by_name: string | null; to_recipients: string[]; sandbox: boolean }
export interface PriorSellerEmailIn { sample_id: string; sent_at: string; to: string[] }
export interface EventIn { row_key: string; kind: EventKind; payload: unknown; actor_name: string | null; at: string }
export interface TrackerInput {
  today: string
  pss: PssIn[]; ss: SsIn[]; certs: Map<string, CertIn>  // latest non-revoked certificate per sample id
  cuppedOn: Map<string, string>                          // PSS id → last cupping_scores.created_at of its lab unit
  contracts: Map<string, ContractIn>; legs: LegIn[]
  trackedClientLabs: Set<string>                         // `${client_id}|${laboratory_id}` with track_ss
  companyName: (id: string | null) => string             // companyDisplayName, '' when unknown
  state: Map<string, StateIn>; requests: RequestIn[]; priorSellerEmails: PriorSellerEmailIn[]
  logisticsAsks: { shipment_id: string; requested_at: string }[]
  events: EventIn[]                                      // ss_events under any key a row may have had
}
