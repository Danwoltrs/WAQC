import { askedCellText, ordinal } from '@/lib/ss-tracker/derive-status'
import { formatDayMonth, formatShipMonth } from '@/lib/ss-tracker/dates'
import type { PssHistoryItem, SsRow } from '@/lib/ss-tracker/types'

export const HOVER_CARD_WIDTH = 380
const GAP = 4
const EDGE = 8

export interface HoverAnchor { top: number; left: number; placement: 'below' | 'above' }

/** Height of the card, estimated before it is measured: a base block plus one line per PSS. */
export function estimateHoverHeight(row: SsRow): number {
  const rejected = row.pss.filter(p => p.rejected).length
  return 150 + 52 * rejected + 38 * (row.pss.length - rejected)
}

/** Below the row when the card fits above the window's bottom edge, otherwise above it. */
export function hoverCardPlacement(
  rowRect: DOMRect, viewportHeight: number, estimatedHeight: number,
): { top: number; placement: 'below' | 'above' } {
  const below = rowRect.bottom + GAP
  if (below + estimatedHeight <= viewportHeight - EDGE) return { top: below, placement: 'below' }
  return { top: Math.max(EDGE, rowRect.top - GAP - estimatedHeight), placement: 'above' }
}

/** Keeps the card's left edge where the page wants it, but inside the window. */
export function clampHoverLeft(left: number, viewportWidth: number): number {
  return Math.max(EDGE, Math.min(left, viewportWidth - HOVER_CARD_WIDTH - EDGE))
}

/** One PSS sample of the contract: its nth, certificate, cupped and decided days, reason and verdict. */
export function PssLine({ item, nth }: { item: PssHistoryItem; nth: number }) {
  const pending = !item.rejected && !item.decidedOn
  const dates = [
    item.cuppedOn ? `Cupped ${formatDayMonth(item.cuppedOn)}` : null,
    item.decidedOn ? `${item.rejected ? 'rejected' : 'approved'} ${formatDayMonth(item.decidedOn)}` : null,
  ].filter(Boolean).join(' · ')
  const chip = item.rejected
    ? { text: 'Rejected', cls: 'bg-red-500/10 text-red-600 dark:text-red-400' }
    : pending
      ? { text: 'Pending', cls: 'bg-muted text-muted-foreground' }
      : { text: 'Approved', cls: 'bg-green-500/10 text-green-600 dark:text-green-400' }
  return (
    <li className="flex items-start gap-2">
      <span className="w-7 shrink-0 text-muted-foreground">{ordinal(nth)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          <span className="font-medium">{item.certificateNumber ?? '—'}</span>
          {dates && <span className="text-muted-foreground"> · {dates}</span>}
        </span>
        {item.rejected && item.reason && <span className="block text-red-600 dark:text-red-400">{item.reason}</span>}
      </span>
      <span className={`shrink-0 rounded-[var(--radius-badge)] px-1.5 py-0.5 text-[11px] font-medium ${chip.cls}`}>{chip.text}</span>
    </li>
  )
}

/** The summary shown when the pointer rests on a tracker row. Never takes the pointer. */
export function SsHoverCard({ row, anchor, today }: { row: SsRow | null; anchor: HoverAnchor; today: string }) {
  if (!row) return null
  const route = [`${row.shipperName} → ${row.clientName}`, row.shipMonth ? formatShipMonth(row.shipMonth) : null].filter(Boolean).join(' · ')
  const goods = [
    row.quality,
    row.bags != null ? `${row.bags} bags` : null,
    `${row.containersExpected} ${row.containersExpected === 1 ? 'container' : 'containers'}`,
  ].filter(Boolean).join(' · ')
  return (
    <div
      role="tooltip"
      data-placement={anchor.placement}
      className="pointer-events-none fixed z-40 rounded-[var(--radius-container)] border border-border bg-popover p-3 text-[12px] leading-snug text-popover-foreground shadow-lg"
      style={{ top: anchor.top, left: anchor.left, width: HOVER_CARD_WIDTH }}
    >
      <div className="font-semibold">{row.contractLabel}</div>
      <div className="text-muted-foreground">{[row.clientName, row.clientRef].filter(Boolean).join(' · ')}</div>
      <div className="mt-1">{route}</div>
      <div className="text-muted-foreground">{goods}</div>
      <div className="mt-2 font-medium">PSS · Approved on {ordinal(row.approvedOnNth)} sample</div>
      <ul className="mt-1 space-y-1.5">
        {row.pss.map((p, i) => <PssLine key={i} item={p} nth={i + 1} />)}
      </ul>
      <div className="mt-2 border-t border-border pt-2 text-muted-foreground">
        SS {row.ssReceived}/{row.containersExpected} received · {askedCellText(row, today).text}
      </div>
    </div>
  )
}
