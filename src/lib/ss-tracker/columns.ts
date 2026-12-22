// src/lib/ss-tracker/columns.ts
// The tracker table's columns, shared by the table and the CSV export so the two never drift:
// header, width (percent of the table, from the approved mockup), the value a header click sorts
// on, and the cell as written to a CSV file. Pure.
import { askedCellText, stuffingCellText } from './derive-status'
import { toBrazilDate } from './dates'
import type { SsRow } from './types'

export type SsColumnKey =
  | 'ship' | 'contract' | 'client' | 'clientRef' | 'quality' | 'shipper' | 'bags' | 'cont'
  | 'vessel' | 'etd' | 'pss' | 'ss' | 'stuffing' | 'asked'

type SortValue = string | number | null

export interface SsColumn {
  key: SsColumnKey
  label: string
  /** Percent of the table width; the select box takes the remaining 2.3. */
  width: number
  align?: 'right'
  sortValue: (row: SsRow) => SortValue
  /** The cell in a CSV file: the table's words, dates as ISO, empty for a placeholder. */
  csv: (row: SsRow, today: string) => string | number
}

export const SELECT_COLUMN_WIDTH = 2.3

/** '42977/26 · 2/3' for the second of three legs, else the bare contract number. */
export function contractText(row: SsRow): string {
  return row.legCount != null && row.legCount > 1 ? `${row.contractLabel} · ${row.legIndex}/${row.legCount}` : row.contractLabel
}

/** The certificate number of the PSS that was approved, null when unknown. */
export function approvedPssCertificate(row: SsRow): string | null {
  return row.pss[row.approvedOnNth - 1]?.certificateNumber ?? null
}

/** 'no sys' when the contract has no sys leg, 'not set' when the leg has no vessel yet. */
export function vesselText(row: SsRow): string {
  if (!row.linkedToSys) return 'no sys'
  return row.vessel?.trim() || 'not set'
}

function lastStuffingAsk(row: SsRow): string | null {
  return row.requests
    .filter(r => r.kind === 'stuffing')
    .map(r => r.sentAt)
    .sort()
    .at(-1) ?? null
}

const orEmpty = (s: string | null | undefined): string => s?.trim() ?? ''
const notDash = (s: string): string => (s === '—' ? '' : s)

export const SS_COLUMNS: SsColumn[] = [
  { key: 'ship', label: 'Ship', width: 3.5, sortValue: r => r.shipMonth, csv: r => orEmpty(r.shipMonth) },
  { key: 'contract', label: 'Contract', width: 6.9, sortValue: r => contractText(r), csv: r => contractText(r) },
  { key: 'client', label: 'Client', width: 4.3, sortValue: r => r.clientName, csv: r => r.clientName },
  { key: 'clientRef', label: 'Client ref', width: 6.9, sortValue: r => r.clientRef, csv: r => orEmpty(r.clientRef) },
  { key: 'quality', label: 'Quality', width: 14.2, sortValue: r => r.quality, csv: r => orEmpty(r.quality) },
  { key: 'shipper', label: 'Shipper', width: 9.5, sortValue: r => r.shipperName, csv: r => r.shipperName },
  { key: 'bags', label: 'Bags', width: 3.8, align: 'right', sortValue: r => r.bags, csv: r => r.bags ?? '' },
  { key: 'cont', label: 'Cont.', width: 2.7, align: 'right', sortValue: r => r.containersExpected, csv: r => r.containersExpected },
  { key: 'vessel', label: 'Vessel', width: 7.9, sortValue: r => (r.linkedToSys ? r.vessel : null), csv: r => vesselText(r) },
  { key: 'etd', label: 'ETD', width: 3.7, sortValue: r => r.etd, csv: r => (r.etd ? toBrazilDate(r.etd) ?? '' : '') },
  { key: 'pss', label: 'PSS cert', width: 8.2, sortValue: r => approvedPssCertificate(r), csv: r => approvedPssCertificate(r) ?? '' },
  // 'of', not '/': a spreadsheet reads '1/3' as the 1st of March.
  { key: 'ss', label: 'SS', width: 2.7, sortValue: r => r.ssReceived, csv: r => `${r.ssReceived} of ${r.containersExpected}` },
  { key: 'stuffing', label: 'Stuffing', width: 12.5, sortValue: r => r.stuffing?.date ?? null, csv: r => notDash(stuffingCellText(r).text) },
  { key: 'asked', label: 'Asked', width: 10.9, sortValue: r => lastStuffingAsk(r), csv: (r, today) => askedCellText(r, today).text },
]
