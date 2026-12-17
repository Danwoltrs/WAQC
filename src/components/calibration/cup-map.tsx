'use client'

import { useMemo } from 'react'
import { CUP_CLEAN, CUP_CLEAN_EDGE, CUP_REJECTED, cupLabel, cupMapGeometry } from '@/lib/calibration/cup-map'
import type { CupLayout } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { useI18n } from './i18n-context'

export interface CupMapProps {
  cups: { cup: number; flagged: number; defects: { defect: string; count: number }[] }[]
  layout: CupLayout
  /** CSS length of one unit (a cup is 10): em on the TV, px on phones. */
  unit?: string
  /** Cups the reader rejected themselves: ringed. */
  mine?: Set<number>
  className?: string
}

/**
 * The cups of a lot as they stood on the table: green when nobody rejected
 * them, red when someone did, with how many cuppers on the cup once it is more
 * than one, and a thin curve from each rejected cup to what it was rejected for.
 */
export function CupMap({ cups, layout, unit = '0.2em', mine, className }: CupMapProps) {
  const i = useI18n()
  const g = useMemo(
    () =>
      cupMapGeometry(
        cups.map((c) => ({
          cup: c.cup,
          flagged: c.flagged,
          label: cupLabel(c.defects, i.defect),
        })),
        layout,
      ),
    [cups, layout, i],
  )
  const summary = g.callouts.length
    ? g.callouts
        .slice()
        .sort((a, b) => a.cup - b.cup)
        .map((c) => `${i.t('cup_n', { n: c.cup })}: ${c.label}`)
        .join('; ')
    : i.t('no_defects')

  return (
    <svg
      viewBox={`0 0 ${g.width} ${g.height}`}
      role="img"
      aria-label={summary}
      className={cn('block h-auto max-w-full overflow-visible text-foreground', className)}
      style={{ width: `calc(${g.width} * ${unit})` }}
    >
      {g.callouts.map((c) => (
        <path key={`l${c.cup}`} d={c.path} fill="none" stroke="hsl(var(--muted-foreground))" strokeOpacity={0.75} strokeWidth={0.3} strokeLinecap="round" />
      ))}
      {g.cups.map((c) => (
        <g key={c.cup}>
          {mine?.has(c.cup) && <circle cx={c.x} cy={c.y} r={g.r + 1.1} fill="none" stroke="var(--cal-you)" strokeWidth={0.8} />}
          <circle
            cx={c.x}
            cy={c.y}
            r={c.flagged ? g.r : g.r - 0.3}
            fill={c.flagged ? CUP_REJECTED : CUP_CLEAN}
            stroke={c.flagged ? 'none' : CUP_CLEAN_EDGE}
            strokeWidth={c.flagged ? 0 : 0.6}
          />
          {c.flagged > 1 && (
            <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize={g.r * 1.05} fontWeight={700} fill="#ffffff" className="tabular-nums">
              {c.flagged}
            </text>
          )}
        </g>
      ))}
      {g.callouts.map((c) => (
        <g key={`t${c.cup}`}>
          <circle cx={c.dot[0]} cy={c.dot[1]} r={0.75} fill="hsl(var(--muted-foreground))" />
          <text x={c.text[0]} y={c.text[1]} dominantBaseline="central" fontSize={g.font} fontWeight={500} fill="currentColor">
            {c.label}
          </text>
        </g>
      ))}
    </svg>
  )
}
