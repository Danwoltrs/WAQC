/**
 * The All labs page: every laboratory's results over a period. Only the route
 * for Santos staff calls this. It reads with the signed-in client, whose
 * database rules already let Santos staff see every laboratory.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { REJECTION_REASONS, reasonLabel, type RejectionReasonKey } from '@/lib/reports/rejection-reasons'
import { loadDecidedLots, loadUndecidedSamples } from './load-lots'
import { openStage, outcomeOfLots, type DecidedLot, type Outcome } from './lots'
import { countByWeek, periodWindows, type AllLabsPeriod, type WeekCount } from './periods'
import { labCity, type LabRow } from './viewer'

export interface AllLabsData {
  period: AllLabsPeriod
  /** Samples registered, type samples included; a contract sibling is not a sample of its own. */
  received: { now: number; before: number }
  outcome: { now: Outcome; before: Outcome }
  weeks: WeekCount[]
  /** Most decided first. `id` is null for lots without a laboratory. */
  labs: Array<{ id: string | null; city: string; open: number } & Outcome>
  /** Lowest approval first. */
  clients: Array<{ id: string | null; name: string; lots: number; bags: number; approvalRate: number; mainReason: string | null }>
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

  const clients = [...groupBy(lots, (l) => l.clientId)]
    .map(([id, own]) => {
      const main = countReasons(own)[0]
      return {
        id,
        name: own.find((l) => l.clientName)?.clientName ?? 'No client',
        lots: own.length,
        bags: Math.round(own.reduce((n, l) => n + l.bags, 0)),
        approvalRate: outcomeOfLots(own).approvalRate ?? 0,
        mainReason: main ? reasonLabel(main.key) : null,
      }
    })
    .sort((a, b) => a.approvalRate - b.approvalRate || b.lots - a.lots || a.name.localeCompare(b.name))

  return {
    period,
    received: { now: received, before: receivedBefore },
    outcome: { now: outcomeOfLots(lots), before: outcomeOfLots(before) },
    weeks: countByWeek(lots, weeks),
    labs,
    clients,
    reasons: countReasons(lots).map(({ key, count }) => ({ label: reasonLabel(key), count })),
  }
}
