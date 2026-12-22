// src/lib/ss-tracker/view.ts
// What the tracker page shows of the rows the server sent: the tab, the Client filter, the search,
// the header sort and the select-all box. Only filtering and ordering: each row's tab and every
// count behind it come from the server. Pure.
import { SS_COLUMNS, type SsColumnKey } from './columns'
import type { SsRow, SsTab } from './types'

export type TrackerTab = SsTab | 'all'

export const TRACKER_TABS: { value: TrackerTab; label: string }[] = [
  { value: 'ask', label: 'To ask' },
  { value: 'waiting', label: 'Waiting reply' },
  { value: 'check', label: 'Check reply' },
  { value: 'pickups', label: 'Pickups' },
  { value: 'send', label: 'They send' },
  { value: 'all', label: 'All' },
  { value: 'done', label: 'Done' },
]

export interface SortState { key: SsColumnKey; dir: 'asc' | 'desc' }

const inTab = (row: SsRow, tab: TrackerTab): boolean => (tab === 'all' ? row.tab !== 'done' : row.tab === tab)

export function tabCounts(rows: SsRow[]): Record<TrackerTab, number> {
  const counts = Object.fromEntries(TRACKER_TABS.map(t => [t.value, 0])) as Record<TrackerTab, number>
  for (const row of rows) {
    counts[row.tab] += 1
    if (row.tab !== 'done') counts.all += 1
  }
  return counts
}

/** The rows of a tab, in the server's order; Pickups by stuffing date, earliest first, undated last. */
export function rowsInTab(rows: SsRow[], tab: TrackerTab): SsRow[] {
  const listed = rows.filter(r => inTab(r, tab))
  if (tab !== 'pickups') return listed
  return listed
    .map((row, i) => ({ row, i }))
    .sort((a, b) => compareValues(a.row.stuffing?.date ?? null, b.row.stuffing?.date ?? null) || a.i - b.i)
    .map(x => x.row)
}

/** The Client filter's key: the client id, else (no company on file) the name shown. */
export const clientKeyOf = (row: SsRow): string => row.clientId ?? `name:${row.clientName}`

export function clientOptions(rows: SsRow[]): { value: string; label: string }[] {
  const byKey = new Map<string, string>()
  for (const row of rows) if (!byKey.has(clientKeyOf(row))) byKey.set(clientKeyOf(row), row.clientName)
  return [...byKey].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
}

function searchText(row: SsRow): string {
  return [
    row.contractLabel, row.clientRef, row.sellerRef, row.shipperName, row.clientName,
    ...row.pss.map(p => p.certificateNumber), ...row.containerNumbers,
  ].filter(Boolean).join('\n').toLowerCase()
}

/** `client` is a clientKeyOf value or 'all'; the search ignores case and surrounding spaces. */
export function filterRows(rows: SsRow[], { client, search }: { client: string; search: string }): SsRow[] {
  const q = search.trim().toLowerCase()
  return rows.filter(row =>
    (client === 'all' || clientKeyOf(row) === client) && (!q || searchText(row).includes(q)))
}

const isEmpty = (v: string | number | null): v is null | '' => v == null || v === ''

/**
 * Empty values last in either direction; text compares the numbers inside it as numbers
 * ('42977/26' before '4500012345'). `sign` -1 reverses everything but the empty values.
 */
function compareValues(a: string | number | null, b: string | number | null, sign: 1 | -1 = 1): number {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) === isEmpty(b) ? 0 : isEmpty(a) ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return sign * (a - b)
  return sign * String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

/** A header click: ascending, then descending, then back to the default order. */
export function nextSort(current: SortState | null, key: SsColumnKey): SortState | null {
  if (current?.key !== key) return { key, dir: 'asc' }
  return current.dir === 'asc' ? { key, dir: 'desc' } : null
}

/** The rows in the header sort's order (ties keep their order); unchanged without a sort. */
export function sortRows(rows: SsRow[], sort: SortState | null): SsRow[] {
  const column = sort && SS_COLUMNS.find(c => c.key === sort.key)
  if (!sort || !column) return rows
  const sign = sort.dir === 'asc' ? 1 : -1
  return rows
    .map((row, i) => ({ row, i, v: column.sortValue(row) }))
    .sort((a, b) => compareValues(a.v, b.v, sign) || a.i - b.i)
    .map(x => x.row)
}

/** The select-all box: adds or removes every row it is given, and leaves the other selected rows alone. */
export function toggleAll(selected: ReadonlySet<string>, rows: SsRow[], checked: boolean): Set<string> {
  const next = new Set(selected)
  for (const row of rows) {
    if (checked) next.add(row.rowKey)
    else next.delete(row.rowKey)
  }
  return next
}
