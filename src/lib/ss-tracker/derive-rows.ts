// src/lib/ss-tracker/derive-rows.ts
// The tracker rows from loaded data: which contracts appear, one row per sys leg, how many SS each
// row expects, which SS samples count for which row, and when a row finishes by itself. Pure.
// Requests, tabs and the Done window are added afterwards (derive-status.ts).
import { MILESTONE_LABEL, normalizeContainerNr } from '@/lib/portal/portal-containers'
import { addDays, daysBetween, monthEnd, monthKey, toBrazilDate } from './dates'
import type { ContractIn, LegIn, PssIn, SsIn, StateIn, TrackerInput } from './input'
import {
  contractKeyOf, earlierRowKeysByGroup, normalizeContractNr, numberForms, pickShipperId, rowKeyOf, stateOfKeys, type Numbered,
} from './keys'
import { LAUNCH_DATE, LOGISTICS_ASK_DAYS, NO_LEG_GRACE_DAYS, type FinishReason, type PssHistoryItem, type SsRow } from './types'

export interface BaseRow extends Omit<SsRow, 'requests' | 'nextNth' | 'tab' | 'stuffing' | 'nextStep' | 'closedReason' | 'stateKey' | 'events'> {
  firstLeg: boolean
  /** Keys this row had before (keys.ts earlierRowKeysByGroup); on leg 1 / the single row, else []. */
  legacyRowKeys: string[]
}

type Finish = Pick<BaseRow, 'finished' | 'finishedOn'>
type Shared = Pick<BaseRow,
  | 'contractKey' | 'pssSampleId' | 'laboratoryId' | 'linkedToSys' | 'contractLabel' | 'clientId' | 'clientName'
  | 'clientRef' | 'sellerRef' | 'quality' | 'shipperId' | 'shipperName' | 'bags' | 'pss' | 'approvedOnNth'>
/** One row of a contract: its sys leg (none for a contract without legs), its containers, the SS it expects. */
interface Slot { leg: LegIn | null; containers: string[]; expected: number }

const OPEN: Finish = { finished: null, finishedOn: null }
const SAILED_MILESTONES = new Set(['loaded_on_vessel', 'departed_awaiting_docs'])
const SAILED_LOAD_STATUSES = new Set(['loaded', 'arrived', 'delivered'])
/** sys `shipments_load_status_check` (mig 0618): a cancelled or washed-out leg; every sys rollup leaves it out. */
const CANCELLED_LOAD_STATUS = 'cancelled'

const nonEmpty = (v: string | null | undefined): string | null => (v?.trim() ? v.trim() : null)
/** The Brazil day of a date or timestamp column. */
const day = (v: string | null | undefined): string | null => (v ? toBrazilDate(v) : null)
const time = (v: string | null | undefined): number => (v ? Date.parse(v) : NaN)
const byTime = (a: string | null, b: string | null): number => (time(a) - time(b)) || 0
const done = (finished: FinishReason, finishedOn: string): Finish => ({ finished, finishedOn })
/** The container numbers in one field; sys can hold two in one ("MSBU1480571/MSNU2310535"). */
const containerParts = (v: string | null): string[] => (v ?? '').split('/').map(normalizeContainerNr).filter(Boolean)

export function buildBaseRows(input: TrackerInput): BaseRow[] {
  const aliases = contractAliases(input.pss)
  const groups = groupByContract(input.pss, aliases, input.contracts)
  const ssByGroup = matchSs(input.ss, groups, aliases, input.contracts)
  const earlier = earlierRowKeysByGroup(groups)
  const legsByContract = new Map<string, LegIn[]>()
  for (const leg of input.legs) legsByContract.set(leg.contract_id, [...(legsByContract.get(leg.contract_id) ?? []), leg])
  return [...groups].flatMap(([key, members]) =>
    contractRows(input, key, members, ssByGroup.get(key) ?? [], legsByContract, earlier.get(key) ?? []))
}

/**
 * Client + number → the sys contract (`c:<id>`) a PSS with that number is linked to. A number two sys
 * contracts share is left out: it cannot say which contract a sample without the link belongs to.
 */
function contractAliases(pss: PssIn[]): Map<string, string> {
  const seen = new Map<string, string | null>()
  for (const p of pss) {
    if (!p.contract_id) continue
    const target = `c:${p.contract_id}`
    for (const form of numberForms(p)) {
      const prev = seen.get(form)
      seen.set(form, prev === undefined || prev === target ? target : null)
    }
  }
  return new Map([...seen].filter((e): e is [string, string] => e[1] != null))
}

/**
 * The sys contract a sample without the link belongs to: only when all its numbers point at one
 * contract, and its Wolthers nr (when set) is that contract's number.
 */
function aliasOf(s: Numbered, aliases: Map<string, string>, contracts: TrackerInput['contracts']): string | undefined {
  const targets = new Set(numberForms(s).flatMap(form => aliases.get(form) ?? []))
  if (targets.size !== 1) return undefined
  const [target] = targets
  const ownNr = normalizeContractNr(s.wolthers_contract_nr)
  if (ownNr && ownNr !== normalizeContractNr(contracts.get(target.slice(2))?.contract_number)) return undefined
  return target
}

/** Live PSS rows per contract, oldest first. A PSS without a sys contract joins the one carrying its number. */
function groupByContract(pss: PssIn[], aliases: Map<string, string>, contracts: TrackerInput['contracts']): Map<string, PssIn[]> {
  const groups = new Map<string, PssIn[]>()
  for (const p of pss) {
    const own = contractKeyOf(p)
    if (!own) continue
    const key = p.contract_id ? own : aliasOf(p, aliases, contracts) ?? own
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  for (const members of groups.values()) members.sort((a, b) => byTime(a.created_at, b.created_at))
  return groups
}

/** Each SS counts for one contract at most: its PSS link, else its sys contract, else client + contract number. */
function matchSs(
  ss: SsIn[], groups: Map<string, PssIn[]>, aliases: Map<string, string>, contracts: TrackerInput['contracts'],
): Map<string, SsIn[]> {
  const groupOfPss = new Map<string, string>()
  for (const [key, members] of groups) for (const p of members) groupOfPss.set(p.id, key)
  const out = new Map<string, SsIn[]>()
  for (const s of ss) {
    const viaLink = s.linked_pss_sample_id ? groupOfPss.get(s.linked_pss_sample_id) : undefined
    const key = viaLink ?? ssGroupByContract(s, groups, aliases, contracts)
    if (key) out.set(key, [...(out.get(key) ?? []), s])
  }
  return out
}

function ssGroupByContract(
  s: SsIn, groups: Map<string, PssIn[]>, aliases: Map<string, string>, contracts: TrackerInput['contracts'],
): string | undefined {
  // contractKeyOf is the sys contract when the SS has one, else the client + contract number.
  const own = contractKeyOf(s)
  if (!own) return undefined
  if (groups.has(own)) return own
  return s.contract_id ? undefined : aliasOf(s, aliases, contracts)
}

/** The approved PSS: certified, not rejected, the latest decision. */
function approvedOf(members: PssIn[], certs: TrackerInput['certs']): PssIn | null {
  let best: PssIn | null = null
  for (const p of members) {
    const issued = certs.get(p.id)
    if (!issued || issued.is_rejected || !issued.issued_at) continue
    if (!best || time(issued.issued_at) > time(certs.get(best.id)!.issued_at)) best = p
  }
  return best
}

function contractRows(
  input: TrackerInput, key: string, members: PssIn[], ssList: SsIn[], legsByContract: Map<string, LegIn[]>, earlierKeys: string[],
): BaseRow[] {
  const pss = approvedOf(members, input.certs)
  const approvedOn = pss ? day(input.certs.get(pss.id)!.issued_at) : null
  if (!pss || !approvedOn || approvedOn < LAUNCH_DATE) return []
  // The group's sys contract: the approved PSS may be one that joined it by number, without the link.
  const contractId = key.startsWith('c:') ? key.slice(2) : null
  const contract = contractId ? input.contracts.get(contractId) ?? null : null
  // A cancelled leg is no leg: no row, no SS, not counted in "2/3". Every leg cancelled finishes the contract.
  const sysLegs = contract ? legsByContract.get(contract.id) ?? [] : []
  const legs = sortLegs(sysLegs.filter(l => l.load_status !== CANCELLED_LOAD_STATUS))
  const legsCancelled = sysLegs.length > 0 && legs.length === 0
  const tracked = input.trackedClientLabs.has(`${pss.client_id}|${pss.laboratory_id}`)
  if (!tracked && !legs.some(l => l.ss_required)) return []

  const slots = legs.length > 0 ? legs.map(leg => slotOf(leg, pss)) : [slotOf(null, pss)]
  const buckets = assignSs(distinctByContainer(ssList), slots, input.today)
  const shared = sharedFields(input, key, pss, contract, members)
  const periodMonth = monthKey(day(contract?.shipment_period_start))
  const noLegMonth = periodMonth ?? monthKey(pss.shipment_month) ?? nonEmpty(pss.shipment_month)

  const rows = slots.map((slot, i): BaseRow => {
    const { leg } = slot
    const received = buckets[i]
    const rowKey = rowKeyOf(key, leg?.id ?? null)
    const legacyRowKeys = i === 0 ? earlierKeys.filter(k => k !== rowKey) : []
    const state = stateOfKeys([rowKey, ...legacyRowKeys], input.state)
    const shipMonth = leg ? periodMonth ?? monthKey(day(leg.etd ?? leg.etd_actual)) : noLegMonth
    return {
      ...shared,
      rowKey,
      shipmentId: leg?.id ?? null,
      legIndex: leg ? i + 1 : null,
      legCount: leg ? legs.length : null,
      shipMonth,
      containersExpected: slot.expected,
      ssReceived: received.length,
      ssRejected: received.filter(s => input.certs.get(s.id)?.is_rejected).length,
      containerNumbers: slot.containers,
      ...legFields(input, leg),
      otherLegs: [],
      firstLeg: false,
      legacyRowKeys,
      ...finishOf(input, slot, received, state, { contract, legsCancelled, shipMonth, approvedOn }),
    }
  })
  for (const row of rows) {
    if (row.legIndex == null) continue
    row.otherLegs = rows.filter(o => o !== row)
      .map(o => ({ rowKey: o.rowKey, legIndex: o.legIndex!, etd: o.etd, vessel: o.vessel }))
  }
  // The first open leg carries what belongs to the contract once (the PSS email's request credit).
  ;(rows.find(r => !r.finished) ?? rows[0]).firstLeg = true
  return rows
}

/** Legs by ETD (no ETD last), then id. */
function sortLegs(legs: LegIn[]): LegIn[] {
  const etdOf = (l: LegIn) => day(l.etd ?? l.etd_actual)
  return [...legs].sort((a, b) => {
    const ea = etdOf(a)
    const eb = etdOf(b)
    if (ea !== eb) return ea == null ? 1 : eb == null ? -1 : ea < eb ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/** Containers expected: the leg's containers, else the PSS container count, else 1; never below 1. */
function slotOf(leg: LegIn | null, pss: PssIn): Slot {
  const containers = leg ? [...new Set(leg.container_numbers.flatMap(containerParts))] : []
  return { leg, containers, expected: Math.max(1, containers.length || (pss.container_count ?? 1)) }
}

/** One SS per container (the newest of a repeat); SS without a container each count. Oldest first. */
function distinctByContainer(list: SsIn[]): SsIn[] {
  const seen = new Set<string>()
  return [...list]
    .sort((a, b) => byTime(b.created_at, a.created_at))
    .filter(s => {
      const nr = normalizeContainerNr(s.container_nr ?? '')
      if (!nr) return true
      if (seen.has(nr)) return false
      seen.add(nr)
      return true
    })
    .reverse()
}

/**
 * An SS whose container is on a leg counts there. The rest fill the legs that have not sailed, in order,
 * then the sailed ones; overflow goes on the last leg.
 */
function assignSs(list: SsIn[], slots: Slot[], today: string): SsIn[][] {
  const buckets = slots.map((): SsIn[] => [])
  const rest: SsIn[] = []
  for (const s of list) {
    const parts = containerParts(s.container_nr)
    const i = slots.findIndex(slot => parts.some(p => slot.containers.includes(p)))
    if (i >= 0) buckets[i].push(s)
    else rest.push(s)
  }
  const sailedNow = slots.map(slot => slot.leg != null && sailed(slot.leg, today))
  const fillOrder = [...slots.keys()].sort((a, b) => Number(sailedNow[a]) - Number(sailedNow[b]))
  for (const s of rest) {
    const i = fillOrder.find(j => buckets[j].length < slots[j].expected)
    buckets[i ?? slots.length - 1].push(s)
  }
  return buckets
}

function sharedFields(input: TrackerInput, key: string, pss: PssIn, contract: ContractIn | null, members: PssIn[]): Shared {
  const clientRef = nonEmpty(contract?.buyer_reference) ?? nonEmpty(pss.qc_client_contract_nr) ?? nonEmpty(pss.buyer_contract_nr)
  const shipperId = pickShipperId(
    contract?.shipper_id ?? pss.exporter_id,
    contract?.seller_id ?? pss.seller_id,
    id => input.companyName(id) || null,
  )
  return {
    contractKey: key,
    pssSampleId: pss.id,
    laboratoryId: pss.laboratory_id,
    linkedToSys: contract != null,
    contractLabel: nonEmpty(contract?.contract_number) ?? nonEmpty(pss.wolthers_contract_nr) ?? clientRef ?? '',
    clientId: pss.client_id,
    clientName: input.companyName(pss.client_id),
    clientRef,
    sellerRef: nonEmpty(contract?.seller_reference) ?? nonEmpty(pss.seller_contract_nr),
    quality: nonEmpty(contract?.quality_description) ?? nonEmpty(pss.quality_description) ?? nonEmpty(pss.quality_name),
    shipperId,
    shipperName: input.companyName(shipperId),
    bags: pss.bag_count ?? contract?.volume_bags ?? null,
    pss: members.map(m => historyItem(input, m.id)),
    approvedOnNth: members.indexOf(pss) + 1,
  }
}

function historyItem(input: TrackerInput, sampleId: string): PssHistoryItem {
  const c = input.certs.get(sampleId)
  return {
    certificateNumber: c?.certificate_number ?? null,
    rejected: c?.is_rejected ?? false,
    cuppedOn: input.cuppedOn.get(sampleId) ?? null,
    decidedOn: c?.issued_at ?? null,
    // Every reason the certificate prints, not only the first.
    reason: c?.violations.length ? c.violations.join('; ') : null,
  }
}

function legFields(input: TrackerInput, leg: LegIn | null) {
  return {
    vessel: nonEmpty(leg?.vessel_name),
    etd: leg ? leg.etd_actual ?? leg.etd : null,
    etdActual: leg?.etd_actual != null,
    booking: nonEmpty(leg?.booking_number),
    milestone: leg?.transport_milestone ? MILESTONE_LABEL[leg.transport_milestone] ?? null : null,
    milestoneAt: leg?.transport_milestone_at ?? null,
    logisticsAskedOn: leg ? latestLogisticsAsk(input, leg.id) : null,
  }
}

/** The latest time logistics asked the shipper about this leg, within LOGISTICS_ASK_DAYS. */
function latestLogisticsAsk(input: TrackerInput, legId: string): string | null {
  let latest: string | null = null
  for (const a of input.logisticsAsks) {
    const asked = a.shipment_id === legId ? day(a.requested_at) : null
    if (!asked || daysBetween(asked, input.today) > LOGISTICS_ASK_DAYS) continue
    if (latest == null || time(a.requested_at) > time(latest)) latest = a.requested_at
  }
  return latest
}

/** What a row's finish is read from besides its slot, its SS and its state. */
interface FinishFacts { contract: ContractIn | null; legsCancelled: boolean; shipMonth: string | null; approvedOn: string }

/** A day that does not move, for a finish with no date of its own: the end of the ship month, else the approval. */
function fixedDayOf({ shipMonth, approvedOn }: FinishFacts): string {
  const month = monthKey(shipMonth)
  return month ? monthEnd(month) : approvedOn
}

/**
 * The first that applies: SS received, contract cancelled, every sys leg cancelled, closed by hand, then
 * (unless kept open) sailed / no SS.
 */
function finishOf(input: TrackerInput, slot: Slot, received: SsIn[], state: StateIn | undefined, facts: FinishFacts): Finish {
  const { today } = input
  const { contract } = facts
  if (received.length >= slot.expected) {
    const latest = [...received].sort((a, b) => byTime(b.created_at, a.created_at))[0]
    return done('received', day(latest.created_at) ?? today)
  }
  if (contract?.cancelled_at) return done('contract_cancelled', day(contract.cancelled_at) ?? today)
  if (facts.legsCancelled) return done('leg_cancelled', fixedDayOf(facts))
  if (state?.closed_at) return done('closed', day(state.closed_at) ?? today)
  if (state?.kept_open_at) return OPEN
  const { leg } = slot
  if (leg) {
    // Never today: a date that moves with today would keep the row in Done for ever.
    const sailedOn = day(leg.etd_actual ?? leg.transport_milestone_at ?? leg.etd) ?? fixedDayOf(facts)
    return sailed(leg, today) ? done('sailed_without_ss', sailedOn) : OPEN
  }
  const month = monthKey(facts.shipMonth)
  if (!month) return OPEN
  const graceEnd = addDays(monthEnd(month), NO_LEG_GRACE_DAYS)
  return today > graceEnd ? done('no_ss_received', graceEnd) : OPEN
}

function sailed(leg: LegIn, today: string): boolean {
  const actual = day(leg.etd_actual)
  return SAILED_MILESTONES.has(leg.transport_milestone ?? '')
    || SAILED_LOAD_STATUSES.has(leg.load_status ?? '')
    || (actual != null && actual <= today)
}
