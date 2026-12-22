// src/lib/ss-tracker/columns.ts
// The tracker table's columns, shared by the table and the CSV export so the two never drift:
// header, width in pixels, the value a header click sorts on, and the cell as written to a CSV file. Pure.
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
  /**
   * Pixels: the narrowest the column is drawn. A short column fits its widest value and its header with
   * the sort arrow (Inter 12 px, tabular figures, measured in Chrome), so it is never cut; a long one
   * (Client ref, Quality, Shipper, Vessel) is cut with an ellipsis. A wider screen shares the extra width
   * out in proportion.
   */
  width: number
  align?: 'right'
  sortValue: (row: SsRow) => SortValue
  /** The cell in a CSV file: the table's words, dates as ISO, empty for a placeholder. */
  csv: (row: SsRow, today: string) => string | number
}

export const SELECT_COLUMN_WIDTH = 36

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
  { key: 'ship', label: 'Ship', width: 62, sortValue: r => r.shipMonth, csv: r => orEmpty(r.shipMonth) },
  { key: 'contract', label: 'Contract', width: 122, sortValue: r => contractText(r), csv: r => contractText(r) },
  { key: 'client', label: 'Client', width: 106, sortValue: r => r.clientName, csv: r => r.clientName },
  { key: 'clientRef', label: 'Client ref', width: 84, sortValue: r => r.clientRef, csv: r => orEmpty(r.clientRef) },
  { key: 'quality', label: 'Quality', width: 140, sortValue: r => r.quality, csv: r => orEmpty(r.quality) },
  { key: 'shipper', label: 'Shipper', width: 88, sortValue: r => r.shipperName, csv: r => r.shipperName },
  { key: 'bags', label: 'Bags', width: 64, align: 'right', sortValue: r => r.bags, csv: r => r.bags ?? '' },
  { key: 'cont', label: 'Cont.', width: 66, align: 'right', sortValue: r => r.containersExpected, csv: r => r.containersExpected },
  { key: 'vessel', label: 'Vessel', width: 64, sortValue: r => (r.linkedToSys ? r.vessel : null), csv: r => vesselText(r) },
  { key: 'etd', label: 'ETD', width: 60, sortValue: r => r.etd, csv: r => (r.etd ? toBrazilDate(r.etd) ?? '' : '') },
  { key: 'pss', label: 'PSS cert', width: 134, sortValue: r => approvedPssCertificate(r), csv: r => approvedPssCertificate(r) ?? '' },
  // 'of', not '/': a spreadsheet reads '1/3' as the 1st of March.
  { key: 'ss', label: 'SS', width: 54, sortValue: r => r.ssReceived, csv: r => `${r.ssReceived} of ${r.containersExpected}` },
  { key: 'stuffing', label: 'Stuffing', width: 158, sortValue: r => r.stuffing?.date ?? null, csv: r => notDash(stuffingCellText(r).text) },
  { key: 'asked', label: 'Asked', width: 140, sortValue: r => lastStuffingAsk(r), csv: (r, today) => askedCellText(r, today).text },
]

/** The table is never drawn narrower than its columns together; past this it scrolls sideways. */
export const TABLE_MIN_WIDTH = SS_COLUMNS.reduce((sum, col) => sum + col.width, SELECT_COLUMN_WIDTH)
