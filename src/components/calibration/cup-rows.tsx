'use client'

import type { ReactNode } from 'react'
import { cupRows } from '@/lib/calibration/cups'
import type { CupLayout } from '@/lib/calibration/types'

export interface CupRowsProps {
  cups: number
  layout: CupLayout
  /** Renders one cup; it fills a square of the computed size. */
  children: (cup: number) => ReactNode
  gap?: number
  min?: number
  max?: number
}

/**
 * The cups of a lot in their table arrangement. Every cup is the same size:
 * the widest row shares the width, between `min` and `max` px, so a long
 * sideways line scrolls across rather than shrinking cups below a thumb.
 */
export function CupRows({ cups, layout, children, gap = 10, min = 40, max = 60 }: CupRowsProps) {
  const rows = cupRows(cups, layout)
  const widest = Math.max(1, ...rows.map((r) => r.length))
  const size = `clamp(${min}px, calc((100cqw - ${(widest - 1) * gap + 8}px) / ${widest}), ${max}px)`
  return (
    <div className="overflow-x-auto [container-type:inline-size]" data-layout={layout}>
      <div className="mx-auto flex w-max min-w-full flex-col items-center p-1" style={{ gap }}>
        {rows.map((row) => (
          <div key={row[0]} className="flex" style={{ gap }}>
            {row.map((cup) => (
              <div key={cup} className="relative shrink-0" style={{ width: size, height: size }}>
                {children(cup)}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
