// src/lib/ss-tracker/load.ts
// Reads what the SS tracker shows, with the service role, and fills the TrackerInput that
// buildTrackerRows turns into rows: WAQC samples, certificates, cupping, sends and the tracker's own
// tables (row state, requests and the change history), and the sys contracts, legs and logistics asks
// (sys tables are only read here).
// No select names samples.tracking_number; certificate numbers pass through shownCertificateNumber.
import type { SupabaseClient } from '@supabase/supabase-js'
import { PRIOR_SEND_SOURCES } from '@/lib/approval-notification/prior-sends'
import { companyDisplayName } from '@/lib/contract-intake-mapping'
import { rejectionViolations } from '@/lib/reports/rejection-reasons'
import { shownCertificateNumber } from '@/lib/sample-reference'
import { sellerRequestsFromDb } from '@/lib/seller-requests/types'
import { chunkIds, selectInChunks } from '@/lib/supabase-in-chunks'
import { selectAllPages } from '@/lib/supabase-paged'
import { addDays } from './dates'
import { buildTrackerRows } from './derive'
import type { CertIn, ContractIn, EventIn, LegIn, PriorSellerEmailIn, PssIn, RequestIn, SsIn, StateIn, TrackerInput } from './input'
import { eventRowKeysOf, normalizeContractNr, numberForms, storedContractKeysOf, type Numbered } from './keys'
import { LAUNCH_DATE, LOGISTICS_ASK_DAYS, type SsRow } from './types'

export interface LoadOpts {
  /** The lab view: filters the seed PSS (and, for a confined caller, every sample read). */
  labId: string | null
  /** The caller reads their own lab only (`!readsAllLabs`): no other lab's PSS history or SS is read. */
  confined: boolean
  today: string
}

const PSS_COLS = `id, contract_id, client_id, laboratory_id, seller_id, exporter_id, buyer_contract_nr, qc_client_contract_nr,
  wolthers_contract_nr, seller_contract_nr, quality_description, bag_count, container_count, shipment_month, created_at, seller_requests,
  lab_source_sample_id, quality_name, quality_spec:client_qualities!samples_quality_spec_id_fkey(custom_name)`
const SS_COLS = `id, contract_id, client_id, linked_pss_sample_id, buyer_contract_nr, qc_client_contract_nr, wolthers_contract_nr,
  container_nr, created_at`
const CERT_COLS = 'sample_id, certificate_number, is_rejected, issued_at, compliance_violations, override_comment'
const CONTRACT_COLS = `id, contract_number, buyer_reference, seller_reference, quality_description, volume_bags,
  shipment_period_start, cancelled_at, shipper_id, seller_id`
const LEG_COLS = `id, contract_id, vessel_name, booking_number, etd, etd_actual, transport_milestone, transport_milestone_at,
  load_status, ss_required, container_numbers,
  shipment_containers!shipment_containers_shipment_id_fkey(container:containers!shipment_containers_container_id_fkey(container_number))`
const STATE_COLS = `row_key, stuffing_date, stuffing_time, stuffing_place, stuffing_source, confirmed_by, confirmed_at, next_step,
  closed_reason, closed_at, kept_open_at`
const REQUEST_COLS = 'row_key, kind, nth, sent_at, sent_by, to_recipients, sandbox'
const EVENT_COLS = 'row_key, kind, payload, actor, at'
const NR_COLUMNS = ['buyer_contract_nr', 'qc_client_contract_nr', 'wolthers_contract_nr'] as const
/** Contract numbers per `.or()` read: three columns each, quoted and URL-encoded, well inside the URI limit. */
const NUMBER_CHUNK = 50

type RawPss = Omit<PssIn, 'seller_requests'> & {
  seller_requests: unknown
  quality_spec?: { custom_name: string | null } | null
}
export interface RawCert {
  sample_id: string | null; certificate_number: string | null; is_rejected: boolean | null; issued_at: string | null
  compliance_violations: unknown; override_comment: string | null
}
export interface RawLeg extends Omit<LegIn, 'container_numbers' | 'ss_required'> {
  ss_required: boolean | null
  container_numbers: unknown
  shipment_containers: { container: { container_number: string | null } | null }[] | null
}
type RawState = Omit<StateIn, 'confirmed_by_name'> & { confirmed_by: string | null }
type RawRequest = Omit<RequestIn, 'sent_by_name'> & { sent_by: string | null }
type RawEvent = Omit<EventIn, 'actor_name'> & { actor: string | null }
export interface RawEmail { sent_at: string | null; to_recipients: unknown; metadata: Record<string, unknown> | null }

// PostgREST builders, untyped: the generated types know neither the tracker tables, samples.seller_requests
// nor the sys columns read here.
type Query = any

const distinct = (values: (string | null | undefined)[]): string[] =>
  [...new Set(values.filter((v): v is string => typeof v === 'string' && v !== ''))]
const distinctById = <T extends { id: string }>(rows: T[]): T[] => [...new Map(rows.map(r => [r.id, r])).values()]
const time = (v: string | null | undefined): number => (v ? Date.parse(v) || 0 : 0)

function failed(what: string, error: any): Error {
  return new Error(`SS tracker: could not read ${what}: ${error?.message ?? String(error)}`)
}

/** A stable order for paging: the given columns, together unique. */
const ordered = (query: Query, orderBy: string[]): Query => orderBy.reduce((qq, col) => qq.order(col), query)

/** `build(chunk)` for every chunk of `ids`, each chunk paged past PostgREST's 1000-row cap. Throws on an error. */
async function readIn<Row>(
  what: string, ids: (string | null | undefined)[], build: (chunk: string[]) => Query, orderBy = ['id'], chunkSize?: number,
): Promise<Row[]> {
  const list = distinct(ids)
  if (list.length === 0) return []
  const { data, error } = await selectInChunks<Row>(list, chunk =>
    selectAllPages<Row>((from, to) => ordered(build(chunk), orderBy).range(from, to)), chunkSize)
  if (error) throw failed(what, error)
  return data ?? []
}

async function readAllPages<Row>(what: string, build: () => Query, orderBy = ['id']): Promise<Row[]> {
  const { data, error } = await selectAllPages<Row>((from, to) => ordered(build(), orderBy).range(from, to))
  if (error) throw failed(what, error)
  return data ?? []
}

/** Rows of the owners' clients whose contract number (any of the three columns) is one of the owners' numbers. */
async function readByNumbers<Row extends Numbered>(
  what: string, owners: Numbered[], build: (clients: string[], numberFilter: string) => Query,
): Promise<Row[]> {
  const forms = new Set(owners.flatMap(numberForms))
  const numbers = contractNumbersOf(owners)
  const rows: Row[] = []
  for (const clients of chunkIds(distinct(owners.map(o => o.client_id)))) {
    rows.push(...await readIn<Row>(what, numbers, chunk => build(clients, numberFilterOf(chunk)), ['id'], NUMBER_CHUNK))
  }
  // Client and number as a pair: another client's contract with the same number is not this one.
  return rows.filter(r => numberForms(r).some(f => forms.has(f)))
}

/** The contract numbers to look up: as stored, and in the form derive compares (trimmed, upper-case). */
export function contractNumbersOf(rows: Numbered[]): string[] {
  const out = new Set<string>()
  for (const r of rows) {
    if (!r.client_id) continue
    for (const col of NR_COLUMNS) {
      const nr = normalizeContractNr(r[col])
      if (nr) out.add(r[col]!).add(nr)
    }
  }
  return [...out]
}

/** `or` filter: any of the three number columns in `numbers`. Every value quoted, so `,` `.` `(` stay inside one. */
export function numberFilterOf(numbers: string[]): string {
  const list = `(${numbers.map(n => `"${n.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`
  return NR_COLUMNS.map(col => `${col}.in.${list}`).join(',')
}

const trimmedOrNull = (v: string | null | undefined): string | null => v?.trim() || null

/**
 * samples.seller_requests is snake_case jsonb; the tracker reads the two ticks it credits. The quality name
 * is the one QC Samples shows: the sample's own, else its client quality's.
 */
export function toPssIn(raw: RawPss): PssIn {
  const { quality_spec: qualitySpec, ...pss } = raw
  const asked = sellerRequestsFromDb(raw.seller_requests)
  return {
    ...pss,
    seller_requests: asked ? { stuffing: asked.stuffing, ssPerContainer: asked.ssPerContainer } : null,
    quality_name: trimmedOrNull(raw.quality_name) ?? trimmedOrNull(qualitySpec?.custom_name),
  }
}

/** One certificate per sample (the latest issued); a legacy lab number is no certificate number. */
export function certMapOf(rows: RawCert[]): Map<string, CertIn> {
  const out = new Map<string, CertIn>()
  for (const r of rows) {
    if (!r.sample_id) continue
    const prev = out.get(r.sample_id)
    if (prev && time(prev.issued_at) >= time(r.issued_at)) continue
    const rejected = r.is_rejected === true
    out.set(r.sample_id, {
      sample_id: r.sample_id,
      certificate_number: shownCertificateNumber(r.certificate_number),
      is_rejected: rejected,
      issued_at: r.issued_at,
      violations: rejectionViolations(rejected, r.compliance_violations, r.override_comment),
    })
  }
  return out
}

/** The row a sample's cupping lives on: its lab unit (one sample per contract), as labSourceId in sample-group reads it. */
export const labUnitOf = (s: Pick<PssIn, 'id' | 'lab_source_sample_id'>): string => s.lab_source_sample_id ?? s.id

/** Sample id → its last cupping score's time. */
export function lastCuppedOf(rows: { sample_id: string | null; created_at: string | null }[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of rows) {
    if (!r.sample_id || !r.created_at) continue
    const prev = out.get(r.sample_id)
    if (!prev || time(r.created_at) > time(prev)) out.set(r.sample_id, r.created_at)
  }
  return out
}

/**
 * The leg's containers, raw: the shipment_containers links and shipments.container_numbers (a jsonb list),
 * trimmed, empties dropped, distinct as written. derive splits "A/B" and normalizes, so nothing is
 * normalized here (normalizing first would glue two containers into one).
 */
export function legContainersOf(raw: Pick<RawLeg, 'container_numbers' | 'shipment_containers'>): string[] {
  const listed = Array.isArray(raw.container_numbers) ? raw.container_numbers : [raw.container_numbers]
  const values = [
    ...(raw.shipment_containers ?? []).map(link => link?.container?.container_number),
    ...listed,
  ]
  return distinct(values.map(v => (typeof v === 'string' ? v.trim() : null)))
}

export function toLegIn(raw: RawLeg): LegIn {
  const { shipment_containers: _links, ...leg } = raw
  return { ...leg, ss_required: raw.ss_required === true, container_numbers: legContainersOf(raw) }
}

/** The addresses of a to_recipients list: `[{ email }]` as the sends write it, a bare string accepted. */
function emailsOf(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return distinct(list.map(e => (typeof e === 'string' ? e : typeof e?.email === 'string' ? e.email : null)))
}

/** The PSS approval emails the seller got: real sends only, a test send reached the test address only. */
export function priorSellerEmailsOf(messages: RawEmail[]): PriorSellerEmailIn[] {
  const out: PriorSellerEmailIn[] = []
  for (const m of messages) {
    const meta = m.metadata ?? {}
    if (!PRIOR_SEND_SOURCES.has(String(meta.source))) continue
    if (meta.side !== 'seller' || meta.sandbox === true || meta.sandbox === 'true') continue
    if (typeof meta.sample_id !== 'string' || !m.sent_at) continue
    out.push({ sample_id: meta.sample_id, sent_at: m.sent_at, to: emailsOf(m.to_recipients) })
  }
  return out
}

/** Live samples of one type, the given columns, in `labOnly` when set. Never `*`: the internal sample number stays out. */
const liveSamples = (q: Query, type: 'pss' | 'ss', cols: string, labOnly: string | null): Query => {
  const query = q.from('samples').select(cols).eq('sample_type', type).is('deleted_at', null)
  return labOnly ? query.eq('laboratory_id', labOnly) : query
}

/** The lab every sample read is held to: the caller's own for a confined caller, else none. */
function sampleLabOf(opts: LoadOpts): string | null {
  if (!opts.confined) return null
  // Fail closed: a confined caller without a lab must not read every lab.
  if (!opts.labId) throw new Error('SS tracker: a caller confined to one laboratory needs that laboratory')
  return opts.labId
}

/**
 * Seeds are the PSS with an approved certificate issued since the launch, in `seedLab` when one is given.
 * Their contracts' history: every live PSS of the same sys contract, or of the same client and contract
 * number, whatever its lab, unless `labOnly` holds every read to the caller's own lab.
 */
async function loadPss(q: Query, seedLab: string | null, labOnly: string | null): Promise<PssIn[]> {
  // Approved = issued (a 'draft' is a pre-certificate on standby), not rejected, the current version.
  const seedCerts = await readAllPages<{ sample_id: string | null }>('approved certificates', () =>
    q.from('certificates').select('sample_id')
      .eq('is_latest', true).eq('status', 'issued').not('is_rejected', 'is', true).is('voided_at', null)
      .not('issued_at', 'is', null).gte('issued_at', LAUNCH_DATE))
  const seeds = await readIn<RawPss>('PSS samples', seedCerts.map(c => c.sample_id), chunk =>
    liveSamples(q, 'pss', PSS_COLS, seedLab).in('id', chunk))
  const [byContract, byNumber] = await Promise.all([
    readIn<RawPss>('PSS samples', seeds.map(p => p.contract_id), chunk =>
      liveSamples(q, 'pss', PSS_COLS, labOnly).in('contract_id', chunk)),
    readByNumbers<RawPss>('PSS samples', seeds, (clients, numberFilter) =>
      liveSamples(q, 'pss', PSS_COLS, labOnly).in('client_id', clients).or(numberFilter)),
  ])
  return distinctById([...seeds, ...byContract, ...byNumber]).map(toPssIn)
}

/** Live SS linked to one of the PSS, on one of their sys contracts, or of the same client and contract number. */
async function loadSs(q: Query, pss: PssIn[], labOnly: string | null): Promise<SsIn[]> {
  const [byLink, byContract, byNumber] = await Promise.all([
    readIn<SsIn>('SS samples', pss.map(p => p.id), chunk =>
      liveSamples(q, 'ss', SS_COLS, labOnly).in('linked_pss_sample_id', chunk)),
    readIn<SsIn>('SS samples', pss.map(p => p.contract_id), chunk =>
      liveSamples(q, 'ss', SS_COLS, labOnly).in('contract_id', chunk)),
    readByNumbers<SsIn>('SS samples', pss, (clients, numberFilter) =>
      liveSamples(q, 'ss', SS_COLS, labOnly).in('client_id', clients).or(numberFilter)),
  ])
  return distinctById([...byLink, ...byContract, ...byNumber])
}

export async function loadTrackerInput(db: SupabaseClient, opts: LoadOpts): Promise<TrackerInput> {
  const q = db as Query
  const { today } = opts
  // Certificates, cupping and prior emails are read by these samples' ids, so they follow the same lab.
  const labOnly = sampleLabOf(opts)
  const pss = await loadPss(q, opts.labId, labOnly)
  const ss = await loadSs(q, pss, labOnly)

  const pssIds = pss.map(p => p.id)
  const contractIds = distinct(pss.map(p => p.contract_id))
  // State, requests and changes stay under the keys a row had before (keys.ts): every contract key form of
  // every PSS, so a PSS linked to sys later, or given a buyer nr later, keeps them.
  const contractKeys = storedContractKeysOf(pss)

  const [certRows, cuppingRows, contractRows, legRows, trackedRows, stateRows, requestRows] = await Promise.all([
    // The certificate of each sample, any decision: the current version, not revoked, not a standby draft.
    readIn<RawCert>('certificates', [...pssIds, ...ss.map(s => s.id)], chunk =>
      q.from('certificates').select(CERT_COLS).in('sample_id', chunk)
        .eq('is_latest', true).eq('status', 'issued').is('voided_at', null)),
    // A sibling contract row is cupped on its lab unit.
    readIn<{ sample_id: string | null; created_at: string | null }>('cupping scores', pss.map(labUnitOf), chunk =>
      q.from('cupping_scores').select('sample_id, created_at').in('sample_id', chunk)),
    readIn<ContractIn>('sys contracts', contractIds, chunk =>
      q.from('contracts').select(CONTRACT_COLS).in('id', chunk)),
    readIn<RawLeg>('sys shipments', contractIds, chunk =>
      q.from('shipments').select(LEG_COLS).in('contract_id', chunk)),
    readAllPages<{ company_id: string; laboratory_id: string }>('client settings', () =>
      q.from('qc_client_settings').select('company_id, laboratory_id').eq('track_ss', true), ['company_id', 'laboratory_id']),
    readIn<RawState>('tracker rows', contractKeys, chunk =>
      q.from('ss_tracker_rows').select(STATE_COLS).in('contract_key', chunk), ['row_key']),
    readIn<RawRequest>('tracker requests', contractKeys, chunk =>
      q.from('ss_requests').select(REQUEST_COLS).in('contract_key', chunk)),
  ])
  const certs = certMapOf(certRows)
  const cuppedByUnit = lastCuppedOf(cuppingRows)
  const cuppedOn = new Map(pss.flatMap(p => {
    const at = cuppedByUnit.get(labUnitOf(p))
    return at ? [[p.id, at] as const] : []
  }))
  const contracts = new Map(contractRows.map(c => [c.id, c]))
  const legs = legRows.map(toLegIn)
  const approvedPssIds = pssIds.filter(id => certs.has(id) && !certs.get(id)!.is_rejected)
  const companyIds = [
    ...pss.flatMap(p => [p.client_id, p.seller_id, p.exporter_id]),
    ...contractRows.flatMap(c => [c.shipper_id, c.seller_id]),
  ]

  const readProfiles = (ids: (string | null)[]) => readIn<{ id: string; full_name: string | null }>('profiles', ids,
    chunk => q.from('profiles').select('id, full_name').in('id', chunk))
  const [askRows, companyRows, profileRows, emailRows, eventRows] = await Promise.all([
    readIn<{ shipment_id: string; requested_at: string }>('logistics asks', legs.map(l => l.id), chunk =>
      q.from('shipment_status_requests').select('shipment_id, requested_at').in('shipment_id', chunk)
        .gte('requested_at', addDays(today, -LOGISTICS_ASK_DAYS))),
    readIn<{ id: string; name: string | null; fantasy_name: string | null }>('companies', companyIds, chunk =>
      q.from('companies').select('id, name, fantasy_name').in('id', chunk)),
    readProfiles([...stateRows.map(s => s.confirmed_by), ...requestRows.map(r => r.sent_by)]),
    readIn<RawEmail>('sent emails', approvedPssIds, chunk =>
      q.from('email_messages').select('sent_at, to_recipients, metadata').eq('status', 'sent')
        .in('metadata->>sample_id', chunk)),
    readIn<RawEvent>('tracker events', eventRowKeysOf(contractKeys, legs), chunk =>
      q.from('ss_events').select(EVENT_COLS).in('row_key', chunk)),
  ])
  const names = new Map(companyRows.map(c => [c.id, companyDisplayName(c)]))
  const people = new Map(profileRows.map(p => [p.id, p.full_name?.trim() || null]))
  // Who made a change is usually known already (they confirmed or sent); the rest are read now.
  const known = new Set(profileRows.map(p => p.id))
  for (const p of await readProfiles(eventRows.map(e => e.actor).filter(id => id != null && !known.has(id)))) {
    people.set(p.id, p.full_name?.trim() || null)
  }
  const personName = (id: string | null) => (id ? people.get(id) ?? null : null)

  return {
    today,
    pss,
    ss,
    certs,
    cuppedOn,
    contracts,
    legs,
    trackedClientLabs: new Set(trackedRows.map(t => `${t.company_id}|${t.laboratory_id}`)),
    companyName: id => (id ? names.get(id) ?? '' : ''),
    state: new Map(stateRows.map(({ confirmed_by, ...s }) => [s.row_key, { ...s, confirmed_by_name: personName(confirmed_by) }])),
    requests: requestRows.map(({ sent_by, ...r }) => ({
      ...r, sent_by_name: personName(sent_by), to_recipients: r.to_recipients ?? [], sandbox: r.sandbox === true,
    })),
    priorSellerEmails: priorSellerEmailsOf(emailRows),
    logisticsAsks: askRows,
    events: eventRows.map(({ actor, ...e }) => ({ ...e, actor_name: personName(actor) })),
  }
}

export async function loadTrackerRows(db: SupabaseClient, opts: LoadOpts): Promise<SsRow[]> {
  return buildTrackerRows(await loadTrackerInput(db, opts))
}
