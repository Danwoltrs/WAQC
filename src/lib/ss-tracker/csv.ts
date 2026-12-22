// src/lib/ss-tracker/csv.ts
// The tracker rows as a CSV file (RFC 4180: comma separated, CRLF lines), with the table's columns.
import { SS_COLUMNS } from './columns'
import type { SsRow } from './types'

// A spreadsheet runs a cell that starts with one of these as a formula.
const FORMULA_START = /^[=+\-@\t\r]/

function cell(value: string | number): string {
  if (typeof value === 'number') return String(value)
  const text = FORMULA_START.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** One header line, then one line per row. `today` (Brazil, 'YYYY-MM-DD') dates the Asked cell's age. */
export function rowsToCsv(rows: SsRow[], today: string): string {
  const header = SS_COLUMNS.map(c => cell(c.label)).join(',')
  const lines = rows.map(row => SS_COLUMNS.map(c => cell(c.csv(row, today))).join(','))
  return [header, ...lines].join('\r\n')
}
