'use client'

import type { ReactNode } from 'react'
import { PALETTE } from '@/components/cupping/cva/wheel/palette'
import { MAX_DOTS, dots, splitRows, wedgeCounts, wedgeDepth, type AgreementRow, type NamedDescriptor } from '@/lib/calibration/agreement'
import { NODES, VIEW, CX, CY, arcPathD } from '@/lib/cva/flavor-wheel-data'
import { cn } from '@/lib/utils'
import { useI18n } from './i18n-context'

/**
 * A lot's flavors, two ways side by side: the SCA wheel with what the table
 * named lit up (deeper as more cuppers named it), and one row per flavor with
 * a dot per cupper, filled where they named it. Sized in em, so the TV and the
 * phone set the scale with their font size.
 */

const GAP = 0.004

export function AgreementWheel({ descriptors, total, className }: { descriptors: NamedDescriptor[]; total: number; className?: string }) {
  const i = useI18n()
  const counts = wedgeCounts(descriptors)
  return (
    <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className={cn('h-auto shrink-0', className)} role="img" aria-label={i.t('aromas_flavors')}>
      {NODES.map((n) => {
        const depth = wedgeDepth(counts.get(n.path.join('>')) ?? 0, total)
        return (
          <path
            key={n.path.join('>')}
            d={arcPathD(n.r0, n.r1, n.a0 + GAP, n.a1 - GAP)}
            fill={depth ? n.color : 'hsl(var(--muted))'}
            fillOpacity={depth || 1}
          />
        )
      })}
      <text x={CX} y={CY - 4} textAnchor="middle" fontSize={38} fontWeight={700} fill="currentColor">{total}</text>
      <text x={CX} y={CY + 22} textAnchor="middle" fontSize={15} fill="currentColor" opacity={0.6}>{i.t('cuppers')}</text>
    </svg>
  )
}

const DOT = {
  host: 'bg-[var(--cal-ref)]',
  me: 'bg-[var(--cal-you)]',
  cupper: 'bg-[#333333] dark:bg-foreground',
  none: 'border-[1.5px] border-muted-foreground/30',
} as const

/** The dots for one flavor; a thin stacked bar past MAX_DOTS cuppers. */
function Dots({ row, total }: { row: AgreementRow; total: number }) {
  if (total > MAX_DOTS) {
    const pct = (n: number) => `${(n / total) * 100}%`
    const me = row.me ? 1 : 0
    return (
      <span className="flex h-[0.5em] w-[8.5em] overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className={DOT.host} style={{ width: pct(row.hosts) }} />
        <span className={DOT.me} style={{ width: pct(me) }} />
        <span className={DOT.cupper} style={{ width: pct(row.count - row.hosts - me) }} />
      </span>
    )
  }
  const size = `calc(min(0.75em, (8.5em - ${(total - 1) * 0.22}em) / ${Math.max(1, total)}))`
  return (
    <span className="flex gap-[0.22em]" aria-hidden>
      {dots(row, total).map((d, k) => (
        <span key={k} className={cn('shrink-0 rounded-full', DOT[d])} style={{ width: size, height: size }} />
      ))}
    </span>
  )
}

export function AgreementList({ rows, total, max = 12, showMe = false, className }: {
  rows: AgreementRow[]
  total: number
  max?: number
  showMe?: boolean
  className?: string
}) {
  const i = useI18n()
  if (!rows.length) return <p className={cn('text-muted-foreground', className)}>{i.t('no_descriptors')}</p>
  const { shown, rest } = splitRows(rows, max)
  const hasHosts = rows.some((r) => r.hosts > 0)
  return (
    <div className={cn('min-w-0', className)}>
      {/* One shared grid so every row's dots start at the same x, right after the longest name. */}
      <ul className="grid grid-cols-[auto_minmax(0,max-content)_auto_auto] items-center justify-start gap-x-[0.6em] gap-y-[0.45em]">
        {shown.map((r) => (
          <li key={r.key} className="contents">
            <span className="h-[0.5em] w-[0.5em] rounded-full" style={{ background: PALETTE.get(r.path[0])?.fill }} aria-hidden />
            <span className={cn('truncate pr-[0.4em]', r.count > 1 && 'font-semibold')} title={r.path.map((p) => i.wheel(p)).join(' / ')}>{i.leaf(r.path)}</span>
            <Dots row={r} total={total} />
            <span className="min-w-[3.2em] text-right text-[0.85em] tabular-nums text-muted-foreground">{i.t('n_of_total', { n: r.count, total })}</span>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <p className="mt-[0.6em] text-[0.85em] text-muted-foreground">
          {i.t('also_named', { list: rest.map((r) => (r.count > 1 ? `${i.leaf(r.path)} (${r.count})` : i.leaf(r.path))).join(', ') })}
        </p>
      )}
      <p className="mt-[0.7em] flex flex-wrap items-center gap-x-[0.9em] gap-y-[0.2em] text-[0.75em] text-muted-foreground">
        <Key dot={DOT.cupper}>{i.t('named_it')}</Key>
        {hasHosts && <Key dot={DOT.host}>{i.t('wolthers_reference')}</Key>}
        {showMe && <Key dot={DOT.me}>{i.t('you')}</Key>}
        <Key dot={DOT.none}>{i.t('did_not_name')}</Key>
      </p>
    </div>
  )
}

function Key({ dot, children }: { dot: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-[0.35em]">
      <span className={cn('h-[0.75em] w-[0.75em] rounded-full', dot)} aria-hidden />
      {children}
    </span>
  )
}
