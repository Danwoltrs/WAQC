'use client'

import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { waitTone, type WaitTone } from '@/lib/dashboard/periods'
import { MONTHS_SHORT } from '@/lib/reports/lab-activity-data'
import { cn } from '@/lib/utils'

/** The bordered box every part of the dashboard sits in. */
export const PANEL = 'overflow-hidden rounded-lg border bg-card'

const TONE_TEXT: Record<WaitTone, string> = {
  none: 'text-muted-foreground',
  amber: 'text-amber-700 dark:text-amber-400',
  red: 'text-red-700 dark:text-red-400',
}
export const waitText = (days: number) => TONE_TEXT[waitTone(days)]

const TONE_FILL: Record<WaitTone, string> = {
  none: 'bg-muted-foreground/40',
  amber: 'bg-amber-500',
  red: 'bg-[#ef4444]',
}
export const waitFill = (days: number) => TONE_FILL[waitTone(days)]

export const daysText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
export const percentText = (n: number | null) => (n === null ? '–' : `${n}%`)
export const durationText = (n: number | null) => (n === null ? '–' : `${n} ${n === 1 ? 'day' : 'days'}`)

/** "14 Dec" from YYYY-MM-DD. */
export function shortDate(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number)
  return `${d} ${MONTHS_SHORT[m - 1]}`
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "Monday 21 December" from YYYY-MM-DD. */
export function longDate(ymd: string): string {
  const date = new Date(`${ymd}T00:00:00Z`)
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
}

const TYPE_LABEL: Record<string, string> = { pss: 'PSS', ss: 'SS', type: 'TYPE', specialty: 'SPEC', stocklot: 'STOCK' }

export function TypeTag({ type }: { type: string | null }) {
  if (!type) return null
  return <span className="rounded-sm bg-accent px-1.5 py-px text-[10px] font-semibold">{TYPE_LABEL[type.toLowerCase()] ?? type.toUpperCase()}</span>
}

export function CouldNotLoad({ what, onRetry, className }: { what: string; onRetry: () => void; className?: string }) {
  return (
    <div role="alert" className={cn('flex flex-wrap items-center gap-2 p-3.5 text-xs text-muted-foreground', className)}>
      <span>{what}</span>
      <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={onRetry}>Try again</Button>
    </div>
  )
}

/** Before the first answer, or in its place when there is none. */
export function FirstLoad({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (error) return <CouldNotLoad what={error} onRetry={onRetry} className={PANEL} />
  return (
    <div role="status" className="flex justify-center p-16">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
      <span className="sr-only">Loading</span>
    </div>
  )
}
