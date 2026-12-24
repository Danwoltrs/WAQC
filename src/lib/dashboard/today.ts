/**
 * The Today page's numbers for one laboratory.
 *
 * `db` is the signed-in client; `admin` (service role) is used only where the
 * database rules hide rows the page must count: cupping sessions, scores and
 * the send queue. The service role skips the database's laboratory rule, so
 * every read is limited to `viewer.lab.id`, or to ids already read under it.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadSendQueue } from '@/lib/approval-notification/send-queue'
import { sendWindowRange } from '@/lib/approval-notification/send-window'
import { reportDay, saoPauloMidnight } from '@/lib/reports/periods'
import { reasonLabel } from '@/lib/reports/rejection-reasons'
import { tinLabelsPendingToday } from '@/lib/tin-labels-pending'
import { loadDecidedLots, loadUndecidedSamples, lotNames, LOT_COLUMNS, readAll, readByIds } from './load-lots'
import {
  lotLabel, nextStep, openStage, outcomeOfLots, rejectedWithoutNewSample,
  type DecidedLot, type OpenStage, type Outcome,
} from './lots'
import { countByDay, countByWeek, lotsAWeek, periodWindows, recentDays, workingDaysWaiting, type WeekCount } from './periods'
import type { DashboardViewer } from './viewer'

/** One part of the page. A part that could not be read says so, and the rest still shows. */
export type Block<T> = { ok: true; data: T } | { ok: false }

interface LotRow {
  label: string
  sampleType: string | null
  client: string | null
  quality: string | null
  seller: string | null
}

export interface OpenLotRow extends LotRow {
  id: string
  stage: OpenStage
  nextStep: string
  waitingDays: number
}

export interface DecidedRow extends LotRow {
  lotId: string
  certificateSampleId: string
  rejected: boolean
  reason: string | null
  /** The Santos day it was decided, YYYY-MM-DD. */
  day: string
}

/** The last days, today included, beside as many days before them. */
export interface RecentDays {
  days: WeekCount[]
  now: Outcome
  before: Outcome
}

export interface RejectedPssRow {
  certificateSampleId: string
  label: string
  client: string | null
  days: number
}

export interface TodayData {
  lab: { id: string; city: string }
  /** Today in Santos, YYYY-MM-DD. */
  date: string
  readOnly: boolean
  canSeeAllLabs: boolean
  /** Longest wait first. */
  open: Block<OpenLotRow[]>
  decidedToday: Block<DecidedRow[]>
  /** `decided` covers the 30 days, newest first. */
  recent: Block<{ decided: DecidedRow[]; week: RecentDays; month: RecentDays }>
  /** One entry per certificate, longest wait first. */
  toSend: Block<{ waitingDays: number[] }>
  tins: Block<number>
  syncIssues: Block<number>
  rejectedPss: Block<RejectedPssRow[]>
  /** Null: this laboratory does not work with pre-certificates. */
  standby: Block<number> | null
  weeks: Block<{ weeks: WeekCount[]; outcome: Outcome; lotsAWeek: number }>
}

const REJECTED_PSS_DAYS = 30
/** The Week and Month views; twice the month must fit in the 12 weeks read. */
const WEEK_DAYS = 7
const MONTH_DAYS = 30

async function block<T>(name: string, load: () => Promise<T>): Promise<Block<T>> {
  try {
    return { ok: true, data: await load() }
  } catch (error) {
    console.error(`[dashboard/today] ${name} could not be read:`, error)
    return { ok: false }
  }
}

/** Per lot: how many cuppers are on it, and how many of them have scored it. */
async function loadCups(admin: SupabaseClient, lotIds: string[]): Promise<Map<string, { done: number; assigned: number }>> {
  const [sessions, scores] = await Promise.all([
    // A specialty panel's roster stays in 'setup'; 'completed' sessions are history.
    readByIds(lotIds, (chunk, from, to) =>
      (admin as any).from('cupping_sessions').select('id, sample_ids, cupper_ids')
        .in('status', ['setup', 'active', 'review']).overlaps('sample_ids', chunk).order('id').range(from, to)),
    readByIds(lotIds, (chunk, from, to) =>
      (admin as any).from('cupping_scores').select('id, sample_id, cupper_id').in('sample_id', chunk).order('id').range(from, to)),
  ])
  const assigned = new Map(lotIds.map((id) => [id, new Set<string>()]))
  for (const s of sessions) for (const id of s.sample_ids ?? []) for (const cupper of s.cupper_ids ?? []) assigned.get(id)?.add(cupper)
  const done = new Map(lotIds.map((id) => [id, new Set<string>()]))
  for (const s of scores) if (assigned.get(s.sample_id)?.has(s.cupper_id)) done.get(s.sample_id)!.add(s.cupper_id)
  return new Map(lotIds.map((id) => [id, { done: done.get(id)!.size, assigned: assigned.get(id)!.size }]))
}

async function loadOpen(db: SupabaseClient, admin: SupabaseClient, labId: string, now: Date): Promise<OpenLotRow[]> {
  const lots = (await loadUndecidedSamples(db, labId, LOT_COLUMNS))
    .map((s) => ({ s, stage: openStage(s) }))
    .filter((l): l is { s: any; stage: OpenStage } => l.stage !== null)
  const cups = await loadCups(admin, lots.filter((l) => l.stage === 'cup').map((l) => l.s.id))
  return lots
    .sort((a, b) => Date.parse(a.s.created_at) - Date.parse(b.s.created_at))
    .map(({ s, stage }) => ({
      id: s.id,
      label: lotLabel(s),
      sampleType: s.sample_type ?? null,
      ...lotNames(s),
      stage,
      nextStep: nextStep(stage, cups.get(s.id) ?? { done: 0, assigned: 0 }),
      waitingDays: workingDaysWaiting(s.created_at, now),
    }))
}

async function loadToSend(admin: SupabaseClient, labId: string, now: Date): Promise<{ waitingDays: number[] }> {
  const result = await loadSendQueue(admin as any, {
    // A plain member of this laboratory, whoever is looking: only its own certificates.
    scope: { ownLabId: labId, isGlobal: false, isHq: false },
    wantDecisions: new Set(['approved', 'rejected']),
    explicitIds: [],
    ...sendWindowRange('4w', reportDay(now.toISOString())),
    clientsView: true,
    chosenClients: null,
  })
  if (result.status !== 200) throw new Error(`The send queue answered ${result.status}`)
  const unsent = (result.body.unsent ?? []) as Array<{ issuedAt: string | null }>
  return { waitingDays: unsent.map((c) => (c.issuedAt ? workingDaysWaiting(c.issuedAt, now) : 0)).sort((a, b) => b - a) }
}

async function countSyncIssues(db: SupabaseClient, labId: string): Promise<number> {
  const issues = await readAll((from, to) =>
    (db as any).from('qc_sys_sync_issues').select('id, sample_id').is('resolved_at', null).order('id').range(from, to))
  const ids = issues.map((i) => i.sample_id).filter((id): id is string => !!id)
  const samples = await readByIds(ids, (chunk, from, to) =>
    (db as any).from('samples').select('id, lab_source_sample_id').in('id', chunk)
      .eq('laboratory_id', labId).is('deleted_at', null).order('id').range(from, to))
  // Every contract of a lot can carry its own open issues; the page counts lots.
  return new Set(samples.map((s) => s.lab_source_sample_id ?? s.id)).size
}

async function countStandby(db: SupabaseClient, labId: string): Promise<number> {
  return (await readAll((from, to) =>
    (db as any)
      .from('certificates')
      .select('id, sample:samples!certificates_sample_id_fkey!inner(id, laboratory_id, deleted_at)')
      .not('standby_at', 'is', null)
      .is('finalized_at', null)
      .is('voided_at', null)
      .is('sample.deleted_at', null)
      .eq('sample.laboratory_id', labId)
      .order('id').range(from, to))).length
}

async function loadRejectedPss(db: SupabaseClient, labId: string, lots: DecidedLot[], now: Date): Promise<RejectedPssRow[]> {
  const since = now.getTime() - REJECTED_PSS_DAYS * 86_400_000
  const rejected = lots.filter((l) => l.rejected && l.sampleType?.toLowerCase() === 'pss' && Date.parse(l.decidedAt) >= since)
  if (rejected.length === 0) return []
  const oldest = rejected.map((l) => l.receivedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0]
  const later = await readAll((from, to) =>
    (db as any)
      .from('samples')
      .select('id, lab_source_sample_id, created_at, wolthers_contract_nr')
      .eq('laboratory_id', labId)
      .eq('sample_type', 'pss')
      .is('deleted_at', null)
      .not('wolthers_contract_nr', 'is', null)
      .gte('created_at', oldest)
      .order('id').range(from, to))
  return rejectedWithoutNewSample(
    rejected,
    later.map((s) => ({ lotId: s.lab_source_sample_id ?? s.id, createdAt: s.created_at, wolthersNr: s.wolthers_contract_nr })),
  )
    .sort((a, b) => Date.parse(a.decidedAt) - Date.parse(b.decidedAt))
    .map((l) => ({
      certificateSampleId: l.certificateSampleId,
      label: l.label,
      client: l.clientName,
      days: workingDaysWaiting(l.decidedAt, now),
    }))
}

/** Newest first. */
function toDecidedRows(lots: DecidedLot[]): DecidedRow[] {
  return [...lots]
    .sort((a, b) => Date.parse(b.decidedAt) - Date.parse(a.decidedAt))
    .map((l) => ({
      lotId: l.lotId,
      certificateSampleId: l.certificateSampleId,
      label: l.label,
      sampleType: l.sampleType,
      client: l.clientName,
      quality: l.quality,
      seller: l.sellerName,
      rejected: l.rejected,
      reason: l.reason && reasonLabel(l.reason),
      day: reportDay(l.decidedAt),
    }))
}

const since = (lots: DecidedLot[], start: string) => lots.filter((l) => Date.parse(l.decidedAt) >= Date.parse(start))

/** `lots` must reach back twice `count` days. */
function lastDays(lots: DecidedLot[], count: number, now: Date): RecentDays {
  const { start, prevStart, days } = recentDays(count, now)
  const own = since(lots, start)
  return {
    days: countByDay(own, days),
    now: outcomeOfLots(own),
    before: outcomeOfLots(since(lots, prevStart).filter((l) => Date.parse(l.decidedAt) < Date.parse(start))),
  }
}

export async function loadToday(db: SupabaseClient, admin: SupabaseClient, viewer: DashboardViewer, now: Date): Promise<TodayData> {
  const labId = viewer.lab.id
  const date = reportDay(now.toISOString())
  const { start, weeks } = periodWindows('12w', now)
  // Three parts read the same lots; a certificate stamped this very second still counts.
  const decided = loadDecidedLots(db, { labId, start, end: new Date(now.getTime() + 60_000).toISOString() })

  const [open, decidedToday, recent, toSend, tins, syncIssues, rejectedPss, standby, weekly] = await Promise.all([
    block('open lots', () => loadOpen(db, admin, labId, now)),
    block('decided today', async () =>
      toDecidedRows(since(await decided, saoPauloMidnight(date)))),
    block('recent days', async () => {
      const lots = await decided
      return {
        decided: toDecidedRows(since(lots, recentDays(MONTH_DAYS, now).start)),
        week: lastDays(lots, WEEK_DAYS, now),
        month: lastDays(lots, MONTH_DAYS, now),
      }
    }),
    block('certificates to send', () => loadToSend(admin, labId, now)),
    block('tin labels', async () => (await tinLabelsPendingToday(db, now, labId)).length),
    block('sys sync issues', () => countSyncIssues(db, labId)),
    block('rejected PSS', async () => loadRejectedPss(db, labId, await decided, now)),
    viewer.lab.preCertCheck ? block('standby', () => countStandby(db, labId)) : Promise.resolve(null),
    block('last 12 weeks', async () => {
      const lots = await decided
      const byWeek = countByWeek(lots, weeks)
      return { weeks: byWeek, outcome: outcomeOfLots(lots), lotsAWeek: lotsAWeek(byWeek) }
    }),
  ])

  return {
    lab: { id: labId, city: viewer.lab.city },
    date,
    readOnly: viewer.readOnly,
    canSeeAllLabs: viewer.canSeeAllLabs,
    open, decidedToday, recent, toSend, tins, syncIssues, rejectedPss, standby,
    weeks: weekly,
  }
}
