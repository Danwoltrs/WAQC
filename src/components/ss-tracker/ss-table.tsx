'use client'

import { memo, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { LIST_BOX, TABLE_HEAD_STICKY } from '@/components/samples/qc-list/types'
import { cn } from '@/lib/utils'
import { SELECT_COLUMN_WIDTH, SS_COLUMNS, TABLE_MIN_WIDTH, approvedPssCertificate, contractText, vesselText, type SsColumnKey } from '@/lib/ss-tracker/columns'
import { formatDayMonth, formatShipMonth } from '@/lib/ss-tracker/dates'
import { askedCellText, stuffingCellText } from '@/lib/ss-tracker/derive-status'
import type { SortState } from '@/lib/ss-tracker/view'
import type { SsRow } from '@/lib/ss-tracker/types'

export interface SsTableProps {
  /** The rows of the current view, in the order shown. */
  rows: SsRow[]
  /** Brazil's date, 'YYYY-MM-DD', from the server: the Asked cell's age. */
  today: string
  selected: ReadonlySet<string>
  onToggle: (rowKey: string, checked: boolean) => void
  /** The header box: every row in `rows`. */
  onToggleAll: (checked: boolean) => void
  /** A click on a row, or Enter on a focused row. */
  onOpen: (rowKey: string) => void
  /** The pointer entered a row (its rect, for the hover card) or left it (nulls). */
  onHover: (rowKey: string | null, rect: DOMRect | null) => void
  /** The row whose drawer is open: highlighted. */
  activeRowKey: string | null
  sort: SortState | null
  onSort: (key: SsColumnKey) => void
  /** Another lab's rows: nothing can be ticked. */
  readOnly?: boolean
  loading?: boolean
  /** Where the header row pins: the height of the page header above it. */
  stickyTop?: number
}

const SKELETON_ROWS = 8
const CELL = 'h-8 px-2 py-0 border-b border-r border-border/60 overflow-hidden text-ellipsis whitespace-nowrap'
const MUTED = 'text-muted-foreground'
// The house "needs a look" and "rejected" pill colours, at badge radius.
const CHIP = 'rounded-sm px-1.5 py-px text-[11px] font-semibold'
const CHECK_CHIP = `${CHIP} bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200`
const URGENT_CHIP = `${CHIP} bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300`

function SortMark({ dir }: { dir: SortState['dir'] | null }) {
  if (!dir) return null
  const Icon = dir === 'asc' ? ArrowUp : ArrowDown
  return <Icon aria-hidden className="h-3 w-3 shrink-0" />
}

function cellContent(row: SsRow, key: SsColumnKey, today: string): ReactNode {
  switch (key) {
    case 'ship': return <span className="text-foreground/70">{formatShipMonth(row.shipMonth)}</span>
    case 'contract':
      return (
        <>
          <span className="font-semibold">{row.contractLabel}</span>
          {row.legCount != null && row.legCount > 1 && <span className={MUTED}>{` · ${row.legIndex}/${row.legCount}`}</span>}
        </>
      )
    case 'client': return row.clientName
    case 'clientRef': return row.clientRef ?? <span className={MUTED}>—</span>
    case 'quality': return row.quality ?? <span className={MUTED}>—</span>
    case 'shipper': return row.shipperName
    case 'bags': return row.bags ?? <span className={MUTED}>—</span>
    case 'cont': return row.containersExpected
    case 'vessel': return row.linkedToSys && row.vessel?.trim() ? row.vessel : <span className={MUTED}>{vesselText(row)}</span>
    case 'etd': return row.etd ? formatDayMonth(row.etd) : <span className={MUTED}>—</span>
    case 'pss': return approvedPssCertificate(row) ?? <span className={MUTED}>—</span>
    case 'ss': {
      const text = `${row.ssReceived}/${row.containersExpected}`
      return row.ssRejected > 0
        ? <span className="font-medium text-red-600 dark:text-red-400" title={`${row.ssRejected} rejected`}>{text}</span>
        : text
    }
    case 'stuffing': {
      const { text, tone } = stuffingCellText(row)
      if (tone === 'check') return <span className={CHECK_CHIP}>{text}</span>
      return tone === 'muted' ? <span className={MUTED}>{text}</span> : text
    }
    case 'asked': {
      const { text, urgent } = askedCellText(row, today)
      if (urgent) return <span className={URGENT_CHIP}>{text}</span>
      return row.requests.some(r => r.kind === 'stuffing') ? text : <span className={MUTED}>{text}</span>
    }
  }
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: SKELETON_ROWS }, (_, i) => (
        <tr key={i} aria-hidden>
          <td className={CELL} />
          {SS_COLUMNS.map(c => (
            <td key={c.key} className={CELL}><div className="h-3 w-3/4 animate-pulse rounded-sm bg-muted" /></td>
          ))}
        </tr>
      ))}
    </>
  )
}

/**
 * The tracker's spreadsheet: one 32 px line per row, cells cut with an ellipsis, a pinned header
 * whose cells sort. Presentational: the page owns the rows, the selection, the sort and what a
 * click opens.
 */
export const SsTable = memo(function SsTable({
  rows, today, selected, onToggle, onToggleAll, onOpen, onHover, activeRowKey, sort, onSort,
  readOnly = false, loading = false, stickyTop = 0,
}: SsTableProps) {
  const selectedCount = rows.filter(r => selected.has(r.rowKey)).length
  const allChecked = rows.length > 0 && selectedCount === rows.length ? true : selectedCount > 0 ? 'indeterminate' : false
  const headCell = cn(TABLE_HEAD_STICKY, 'h-[30px] px-2 py-0 border-r border-border/60 text-[12px] font-medium text-muted-foreground whitespace-nowrap overflow-hidden')

  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, rowKey: string) => {
    // Only the row itself: Enter on its checkbox is the checkbox's own.
    if (e.key !== 'Enter' || e.target !== e.currentTarget) return
    e.preventDefault()
    onOpen(rowKey)
  }

  return (
    <table
      aria-busy={loading || undefined}
      className="w-full table-fixed border-separate border-spacing-0 text-[12px]"
      style={{ minWidth: TABLE_MIN_WIDTH }}
    >
      <thead>
        <tr>
          <th scope="col" className={cn(headCell, 'pl-3')} style={{ width: `${SELECT_COLUMN_WIDTH}px`, top: stickyTop }}>
            <Checkbox
              className={LIST_BOX}
              checked={allChecked}
              disabled={readOnly || loading || rows.length === 0}
              onCheckedChange={checked => onToggleAll(checked === true)}
              aria-label="Select all"
            />
          </th>
          {SS_COLUMNS.map(col => {
            const dir = sort?.key === col.key ? sort.dir : null
            return (
              <th
                key={col.key}
                scope="col"
                data-col={col.key}
                aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}
                className={cn(headCell, col.align === 'right' ? 'text-right' : 'text-left')}
                style={{ width: `${col.width}px`, top: stickyTop }}
              >
                <button
                  type="button"
                  onClick={() => onSort(col.key)}
                  title={col.label}
                  className={cn('inline-flex max-w-full items-center gap-1 hover:text-foreground', col.align === 'right' && 'flex-row-reverse', dir && 'text-foreground')}
                >
                  <span className="truncate">{col.label}</span>
                  <SortMark dir={dir} />
                </button>
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody>
        {loading ? (
          <SkeletonRows />
        ) : rows.length === 0 ? (
          <tr>
            <td colSpan={SS_COLUMNS.length + 1} className="h-10 px-3 text-muted-foreground">Nothing here.</td>
          </tr>
        ) : (
          rows.map(row => {
            const active = row.rowKey === activeRowKey
            return (
              <tr
                key={row.rowKey}
                tabIndex={0}
                data-row-key={row.rowKey}
                aria-current={active || undefined}
                onClick={() => onOpen(row.rowKey)}
                onKeyDown={e => onRowKey(e, row.rowKey)}
                onMouseEnter={e => onHover(row.rowKey, e.currentTarget.getBoundingClientRect())}
                onMouseLeave={() => onHover(null, null)}
                className={cn(
                  'cursor-pointer outline-none transition-colors focus-visible:shadow-[inset_2px_0_0_hsl(var(--primary))]',
                  active ? 'bg-primary/10' : 'hover:bg-accent/40 focus-visible:bg-accent/40',
                )}
              >
                {/* The box's cell swallows the click, so a tick never opens the row. */}
                <td className={cn(CELL, 'pl-3')} onClick={e => e.stopPropagation()}>
                  <Checkbox
                    className={LIST_BOX}
                    checked={selected.has(row.rowKey)}
                    disabled={readOnly}
                    onCheckedChange={checked => onToggle(row.rowKey, checked === true)}
                    aria-label={`Select ${contractText(row)}`}
                  />
                </td>
                {SS_COLUMNS.map(col => (
                  <td key={col.key} className={cn(CELL, col.align === 'right' && 'text-right', 'tabular-nums')}>
                    {cellContent(row, col.key, today)}
                  </td>
                ))}
              </tr>
            )
          })
        )}
      </tbody>
    </table>
  )
})
