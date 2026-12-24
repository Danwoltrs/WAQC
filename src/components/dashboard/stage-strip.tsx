'use client'

import Link from 'next/link'
import type { DecidedRow, TodayData } from '@/lib/dashboard/today'
import { cn } from '@/lib/utils'
import { DAY_VIEWS, type DayView } from './day-views'
import { daysText, PANEL, waitFill, waitText } from './parts'

export type StageFilter = 'assign' | 'cup' | 'grade' | 'decided'

const MAX_TICKS = 40
/** The decided ticks stay on one line, whatever the period. */
const DECIDED_TICKS = 26
const TILE = 'flex min-w-0 flex-col gap-1.5 border-b-2 border-transparent px-4 pb-2.5 pt-3 text-left shadow-[1px_0_0_hsl(var(--border)),0_1px_0_hsl(var(--border))]'

/** One tick per lot; past the limit they keep the proportion, so rejected ones never fall off the end. */
function outcomeTicks(approved: number, rejected: number): string[] {
  const total = approved + rejected
  const scale = Math.min(1, DECIDED_TICKS / Math.max(1, total))
  const red = rejected === 0 ? 0 : Math.max(1, Math.round(rejected * scale))
  const green = approved === 0 ? 0 : Math.max(1, Math.min(approved, Math.round(total * scale) - red))
  return [...Array(green).fill('bg-primary'), ...Array(red).fill('bg-[#ef4444]')]
}

function Tile({ name, count, sub, subClass, ticks }: { name: string; count: number | null; sub: string; subClass?: string; ticks: string[] }) {
  return (
    <>
      <span className="text-xs font-medium text-muted-foreground">{name}</span>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className={cn('text-2xl font-semibold leading-[30px] tabular-nums', !count && 'text-muted-foreground')}>{count ?? '–'}</span>
        <span className={cn('text-xs text-muted-foreground', subClass)}>{sub}</span>
      </span>
      <span aria-hidden className="flex min-h-[14px] flex-wrap gap-[3px]">
        {ticks.slice(0, MAX_TICKS).map((fill, i) => <span key={i} className={cn('h-[14px] w-[5px] rounded-[1.5px]', fill)} />)}
      </span>
    </>
  )
}

/** Where the lots are: five stages, one tick per lot, coloured by how long it has waited. */
export function StageStrip({ data, view, decided, filter, onFilter }: { data: TodayData; view: DayView; decided: DecidedRow[] | null; filter: StageFilter | null; onFilter: (f: StageFilter | null) => void }) {
  const waiting = (days: number[] | null) => {
    if (days === null) return { count: null, sub: 'could not load', ticks: [] }
    const oldest = days[0] ?? 0
    return {
      count: days.length,
      sub: days.length === 0 ? 'nothing waiting' : oldest === 0 ? 'from today' : `oldest ${daysText(oldest)}`,
      subClass: waitText(oldest),
      ticks: days.map(waitFill),
    }
  }
  const { open, toSend } = data
  const inStage = (stage: StageFilter) =>
    waiting(open.ok ? open.data.filter((l) => l.stage === stage).map((l) => l.waitingDays) : null)

  const rejected = decided?.filter((l) => l.rejected).length ?? 0
  const approved = (decided?.length ?? 0) - rejected
  const decidedSub = !decided
    ? 'could not load'
    : decided.length === 0 ? (view === 'today' ? 'none yet' : 'none')
    : [approved && `${approved} approved`, rejected && `${rejected} rejected`].filter(Boolean).join(', ')

  const stages: Array<{ key: StageFilter; tile: React.ComponentProps<typeof Tile> }> = [
    { key: 'assign', tile: { name: 'To assign', ...inStage('assign') } },
    { key: 'cup', tile: { name: 'On the cupping table', ...inStage('cup') } },
    { key: 'grade', tile: { name: 'Grading left', ...inStage('grade') } },
    {
      key: 'decided',
      tile: {
        name: DAY_VIEWS[view].tile,
        count: decided?.length ?? null,
        sub: decidedSub,
        ticks: outcomeTicks(approved, rejected),
      },
    },
  ]
  const send = <Tile name="Certificates to send" {...waiting(toSend.ok ? toSend.data.waitingDays : null)} />

  return (
    <section aria-label="Where the lots are" className={cn(PANEL, 'grid grid-cols-2 lg:grid-cols-5')}>
      {stages.map(({ key, tile }) => (
        <button
          key={key}
          type="button"
          aria-pressed={filter === key}
          onClick={() => onFilter(filter === key ? null : key)}
          className={cn(TILE, 'hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', filter === key && 'border-primary bg-accent')}
        >
          <Tile {...tile} />
        </button>
      ))}
      {data.readOnly ? (
        <div className={cn(TILE, 'max-lg:col-span-2')}>{send}</div>
      ) : (
        <Link href="/certificates" className={cn(TILE, 'hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-lg:col-span-2')}>
          {send}
        </Link>
      )}
    </section>
  )
}
