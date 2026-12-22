'use client'

import { useState } from 'react'
import type { WeekCount } from '@/lib/dashboard/periods'
import { cn } from '@/lib/utils'
import { shortDate } from './parts'

export const REJECTED_FILL = 'bg-[#ef4444]'

/**
 * Lots decided per week (or per day), approved with rejected on top. Hover, or the arrow
 * keys, read one week out; a hidden table carries the same numbers.
 */
export function WeeksChart({ weeks, size, unit = 'week' }: { weeks: WeekCount[]; size: 'small' | 'large'; unit?: 'week' | 'day' }) {
  const [picked, setPicked] = useState<number | null>(null)
  const large = size === 'large'
  const height = large ? 170 : 100
  const max = Math.max(1, ...weeks.map((w) => w.approved + w.rejected))
  const px = (n: number) => (n === 0 ? 0 : Math.max(3, Math.round((n / max) * (height - 4))))
  // At most a dozen dates under the bars, whatever the period.
  const every = Math.ceil(weeks.length / 12)
  const numbered = large && weeks.length <= 20
  // The large chart sits under a title that already says what it counts.
  const title = `Lots decided per ${unit}`
  const idle = !large ? title : numbered ? 'Number on top = rejected' : 'Hover a week to read it'
  const week = picked === null ? undefined : weeks[picked]

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!step || weeks.length === 0) return
    e.preventDefault()
    setPicked((i) => (i === null ? weeks.length - 1 : Math.min(weeks.length - 1, Math.max(0, i + step))))
  }

  return (
    <div className="relative">
      <div className="flex min-h-4 flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground">
        <span aria-live="polite">
          {week ? `${unit === 'week' ? 'Week of ' : ''}${shortDate(week.week)}: ${week.approved} approved, ${week.rejected} rejected` : idle}
        </span>
        <span className="flex gap-3">
          <span><span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-[2px] bg-primary" />Approved</span>
          <span><span aria-hidden className={cn('mr-1 inline-block h-2 w-2 rounded-[2px]', REJECTED_FILL)} />Rejected</span>
        </span>
      </div>
      <div
        role="group"
        aria-label={`${title}. Use the left and right arrow keys to read each ${unit}.`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onMouseLeave={() => setPicked(null)}
        onBlur={() => setPicked(null)}
        className={cn('mt-2.5 flex items-end border-b focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', weeks.length > 20 ? 'gap-[2px]' : 'gap-1.5')}
        style={{ height: height + (large ? 18 : 0) }}
      >
        {weeks.map((w, i) => (
          <div
            key={w.week}
            onMouseEnter={() => setPicked(i)}
            className={cn('flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-[2px]', picked !== null && picked !== i && 'opacity-50')}
          >
            {numbered && w.rejected > 0 && <span className="text-[11px] tabular-nums leading-4 text-muted-foreground">{w.rejected}</span>}
            {w.rejected > 0 && <span className={cn('w-full rounded-t-[3px]', large ? 'max-w-[26px]' : 'max-w-[18px]', REJECTED_FILL)} style={{ height: px(w.rejected) }} />}
            {w.approved > 0 && (
              <span className={cn('w-full bg-primary', large ? 'max-w-[26px]' : 'max-w-[18px]', w.rejected === 0 && 'rounded-t-[3px]')} style={{ height: px(w.approved) }} />
            )}
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 text-[11px] text-muted-foreground">
        {large ? (
          <div className={cn('flex', weeks.length > 20 ? 'gap-[2px]' : 'gap-1.5')}>
            {weeks.map((w, i) => (
              <span key={w.week} className="relative h-4 min-w-0 flex-1">
                {i % every === 0 && <span className={cn('absolute left-1/2 -translate-x-1/2 whitespace-nowrap', i % (every * 3) !== 0 && weeks.length > 6 && 'max-sm:hidden')}>{shortDate(w.week)}</span>}
              </span>
            ))}
          </div>
        ) : (
          weeks.length > 0 && <div className="flex justify-between"><span>{shortDate(weeks[0].week)}</span><span>{unit === 'week' ? 'This week' : 'Today'}</span></div>
        )}
      </div>
      {/* The wrapper hides it: a table ignores the 1px height and would stretch the page. */}
      <div className="sr-only">
        <table>
          <caption>{title}</caption>
          <thead><tr><th scope="col">{unit === 'week' ? 'Week of' : 'Day'}</th><th scope="col">Approved</th><th scope="col">Rejected</th></tr></thead>
          <tbody>{weeks.map((w) => <tr key={w.week}><th scope="row">{shortDate(w.week)}</th><td>{w.approved}</td><td>{w.rejected}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  )
}
