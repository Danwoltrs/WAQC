/**
 * The All labs page: every laboratory's results over a period. Only the route
 * for Santos staff calls this. It reads with the signed-in client, whose
 * database rules already let Santos staff see every laboratory.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { reportDay } from '@/lib/reports/periods'
import { REJECTION_REASONS, reasonLabel, type RejectionReasonKey } from '@/lib/reports/rejection-reasons'
import { loadDecidedLots, loadUndecidedSamples } from './load-lots'
import { openStage, outcomeOfLots, type DecidedLot, type Outcome } from './lots'
import { countByWeek, periodWindows, type AllLabsPeriod, type WeekCount } from './periods'
import { labCity, type LabRow } from './viewer'

interface Result {
  name: string
  lots: number
  bags: number
  approvalRate: number
  mainReason: string | null
}

export interface ClientResult extends Result {
  id: string | null
  before: { lots: number; approvalRate: number | null }
  /** Lowest approval first. */
  suppliers: Array<Result & { rejected: number }>
  reasons: Array<{ label: string; count: number }>
  /** Newest first. */
  rejections: Array<{
    certificateSampleId: string
    label: string
    sampleType: string | null
    seller: string | null
    quality: string | null
    lab: string | null
    /** The Santos day it was decided, YYYY-MM-DD. */
    day: string
    /** Every reason, worst first. */
    reasons: string[]
  }>
}

export interface AllLabsData {
  period: AllLabsPeriod
  /** Samples registered, type samples included; a contract sibling is not a sample of its own. */
  received: { now: number; before: number }
  outcome: { now: Outcome; before: Outcome }
  weeks: WeekCount[]
  /** Most decided first. `id` is null for lots without a laboratory. */
  labs: Array<{ id: string | null; city: string; open: number } & Outcome>
  /** Lowest approval first. */
  clients: ClientResult[]
  /** Each rejected lot once, under its worst reason; most frequent first. */
  reasons: Array<{ label: string; count: number }>
}

function groupBy<T>(rows: T[], key: (row: T) => string | null): Map<string | null, T[]> {
  const groups = new Map<string | null, T[]>()
  for (const row of rows) {
    const k = key(row)
    const group = groups.get(k)
    if (group) group.push(row)
    else groups.set(k, [row])
  }
  return groups
}

/** Most frequent first; a tie goes to the more severe reason. */
function countReasons(lots: DecidedLot[]): Array<{ key: RejectionReasonKey; count: number }> {
  return REJECTION_REASONS
    .map(({ key }) => ({ key, count: lots.filter((l) => l.reason === key).length }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
}

const labelled = (lots: DecidedLot[]) => countReasons(lots).map(({ key, count }) => ({ label: reasonLabel(key), count }))

function resultOf(name: string, lots: DecidedLot[]): Result {
  return {
    name,
    lots: lots.length,
    bags: Math.round(lots.reduce((n, l) => n + l.bags, 0)),
    approvalRate: outcomeOfLots(lots).approvalRate ?? 0,
    mainReason: labelled(lots)[0]?.label ?? null,
  }
}

const worstFirst = (a: Result, b: Result) => a.approvalRate - b.approvalRate || b.lots - a.lots || a.name.localeCompare(b.name)

async function countReceived(db: SupabaseClient, start: string, end: string): Promise<number> {
  const { count, error } = await (db as any)
    .from('samples')
    .select('id', { count: 'exact', head: true })
    .is('lab_source_sample_id', null)
    .is('deleted_at', null)
    .gte('created_at', start)
    .lt('created_at', end)
  if (error) throw error
  if (count == null) throw new Error('The samples received could not be counted')
  return count
}

async function loadLaboratories(db: SupabaseClient): Promise<Array<LabRow & { is_active: boolean | null }>> {
  const { data, error } = await (db as any).from('laboratories').select('id, name, city, country, is_active')
  if (error) throw error
  return data ?? []
}

export async function loadAllLabs(db: SupabaseClient, period: AllLabsPeriod, now: Date): Promise<AllLabsData> {
  const { start, end, prevStart, prevEnd, weeks } = periodWindows(period, now)
  const [laboratories, lots, before, undecided, received, receivedBefore] = await Promise.all([
    loadLaboratories(db),
    loadDecidedLots(db, { labId: null, start, end }),
    loadDecidedLots(db, { labId: null, start: prevStart, end: prevEnd }),
    loadUndecidedSamples(db, null, 'id, laboratory_id, status, workflow_stage'),
    countReceived(db, start, end),
    countReceived(db, prevStart, prevEnd),
  ])

  const decidedByLab = groupBy(lots, (l) => l.laboratoryId)
  const openByLab = groupBy(undecided.filter((s) => openStage(s) !== null), (s: any) => s.laboratory_id ?? null)
  const labRow = (id: string | null, city: string) => ({
    id, city, open: openByLab.get(id)?.length ?? 0, ...outcomeOfLots(decidedByLab.get(id) ?? []),
  })
  const labs = [
    ...laboratories.map((lab) => ({ ...labRow(lab.id, labCity(lab)), listed: lab.is_active === true })),
    { ...labRow(null, 'No laboratory'), listed: false },
  ]
    .filter((l) => l.listed || l.open > 0 || l.decided > 0)
    .map(({ listed: _listed, ...lab }) => lab)
    .sort((a, b) => b.decided - a.decided || b.open - a.open || a.city.localeCompare(b.city))

  const cityOf = new Map(laboratories.map((lab) => [lab.id, labCity(lab)]))
  const beforeByClient = groupBy(before, (l) => l.clientId)
  const clients = [...groupBy(lots, (l) => l.clientId)]
    .map(([id, own]): ClientResult => {
      const earlier = beforeByClient.get(id) ?? []
      return {
        id,
        ...resultOf(own.find((l) => l.clientName)?.clientName ?? 'No client', own),
        before: { lots: earlier.length, approvalRate: outcomeOfLots(earlier).approvalRate },
        suppliers: [...groupBy(own, (l) => l.sellerName)]
          .map(([name, theirs]) => ({ ...resultOf(name ?? 'No seller', theirs), rejected: theirs.filter((l) => l.rejected).length }))
          .sort(worstFirst),
        reasons: labelled(own),
        rejections: own
          .filter((l) => l.rejected)
          .sort((a, b) => Date.parse(b.decidedAt) - Date.parse(a.decidedAt))
          .map((l) => ({
            certificateSampleId: l.certificateSampleId,
            label: l.label,
            sampleType: l.sampleType,
            seller: l.sellerName,
            quality: l.quality,
            lab: (l.laboratoryId && cityOf.get(l.laboratoryId)) || null,
            day: reportDay(l.decidedAt),
            reasons: l.reasons.map(reasonLabel),
          })),
      }
    })
    .sort(worstFirst)

  return {
    period,
    received: { now: received, before: receivedBefore },
    outcome: { now: outcomeOfLots(lots), before: outcomeOfLots(before) },
    weeks: countByWeek(lots, weeks),
    labs,
    clients,
    reasons: labelled(lots),
  }
}
