'use client'

import { cn } from '@/lib/utils'
import { PANEL } from './parts'
import { REJECTED_FILL } from './weeks-chart'

/** What the All labs page and its client panel both show. */

/** Approval under this is worth a look. */
const LOW_APPROVAL = 80

export const TITLE = 'text-sm font-semibold'
export const HEAD = 'h-[30px] px-2 font-medium text-muted-foreground'
export const NUMBER = 'px-2 text-right tabular-nums'
export const count = (n: number) => n.toLocaleString('en-US')

/** A bar and its percentage; red when low. */
export function ApprovalBar({ rate }: { rate: number }) {
  const low = rate < LOW_APPROVAL
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <span data-low={low || undefined} className={cn('block h-full rounded-full', low ? REJECTED_FILL : 'bg-muted-foreground/40')} style={{ width: `${rate}%` }} />
      </span>
      <span className="w-9 text-right tabular-nums">{rate}%</span>
    </span>
  )
}

export interface Total {
  name: string
  value: string
  note: string
}

export function TotalsStrip({ totals }: { totals: Total[] }) {
  return (
    <section aria-label="Totals" className={cn(PANEL, 'grid grid-cols-2 lg:grid-cols-4')}>
      {totals.map((t) => (
        <div key={t.name} className="min-w-0 px-4 py-3 shadow-[1px_0_0_hsl(var(--border)),0_1px_0_hsl(var(--border))]">
          <div className="text-xs font-medium text-muted-foreground">{t.name}</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-2xl font-semibold leading-[30px] tabular-nums">{t.value}</span>
            <span className="text-xs text-muted-foreground">{t.note}</span>
          </div>
        </div>
      ))}
    </section>
  )
}

/** Each rejected lot once, under its worst reason. */
export function Reasons({ reasons }: { reasons: Array<{ label: string; count: number }> }) {
  const total = reasons.reduce((n, r) => n + r.count, 0)
  const most = Math.max(1, ...reasons.map((r) => r.count))
  return (
    <section aria-label="Why lots were rejected" className={cn(PANEL, 'min-w-0 px-4 pb-3.5 pt-3')}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className={TITLE}>Why lots were rejected</h2>
        {total > 0 && <span className="text-xs text-muted-foreground">{count(total)} {total === 1 ? 'lot' : 'lots'}, by worst reason</span>}
      </div>
      {total === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No lot was rejected in this period</p>
      ) : (
        <ul className="mt-3 space-y-2.5 text-[13px]">
          {reasons.map((r) => (
            <li key={r.label} className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2.5">
              <span className="truncate" title={r.label}>{r.label}</span>
              <span className="flex items-center gap-2 pr-8">
                <span aria-hidden className="h-3.5 min-w-[3px] rounded-r-[4px] bg-muted-foreground/40" style={{ width: `${(r.count / most) * 100}%` }} />
                <span className="text-xs tabular-nums">{count(r.count)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
