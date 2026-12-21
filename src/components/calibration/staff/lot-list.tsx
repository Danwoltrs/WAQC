'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { ArrowDown, ArrowUp, Check, ListChecks, Lock, LockOpen, Pencil, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { flightOf, flightsOf, inFlight, rangeBetween } from '@/lib/calibration/flights'
import { isGraded, type Grading } from '@/lib/calibration/grading'
import { farmBesideName, formatAltitude } from '@/lib/calibration/lot-facts'
import type { CalibrationSample, LabelPhotoView } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'

function gradingSummary(g: Grading | null): string | null {
  if (!g || !isGraded(g)) return null
  const parts: string[] = []
  if (g.moisture !== null) parts.push(`${g.moisture}% moisture`)
  if (g.water_activity !== null) parts.push(`aw ${g.water_activity}`)
  if (g.total !== null) parts.push(`${g.total} defects`)
  const top = Object.entries(g.screens).filter(([k]) => k !== 'below').sort((a, b) => Number(b[0]) - Number(a[0]))
  const over16 = top.filter(([k]) => Number(k) >= 16).reduce((n, [, v]) => n + v, 0)
  if (top.length) parts.push(`${Math.round(over16)}% #16 up`)
  if (g.green_aspect) parts.push(g.green_aspect)
  return parts.join(' · ') || 'Graded'
}

/** Shown under the lot name; the quality sits beside it. */
const lotFacts = (s: CalibrationSample): string[] =>
  [farmBesideName(s), s.producer, s.origin, s.region, formatAltitude('en', s.altitude), s.variety, s.process, s.crop_year, s.screen, s.exporter, s.reference]
    .filter((v): v is string => !!v)

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Clicks on the row's own buttons and links are theirs, not a pick. */
const onControl = (e: MouseEvent) => !!(e.target as HTMLElement).closest('button, a, input, textarea, [role="menuitem"]')

export type LotListProps = {
  samples: CalibrationSample[]
  /** Kept label photos by lot; the first shows beside the lot. */
  photos?: Record<string, LabelPhotoView[]>
  activeFlight: number
  /** Flights locked: their scores and ranking are final. */
  lockedFlights: number[]
  /** Results revealed or the session closed: the flights are final, no lot moves. */
  frozen?: boolean
  cuppers: number
  /** Cuppers with a complete sheet on the lot. */
  complete: (sampleId: string) => number
  onReorder: (order: string[]) => void
  /** Resolves true once moved, to clear the picks. */
  onMove: (ids: string[], flight: number | 'new') => Promise<boolean>
  onActivate: (flight: number) => void
  onLock: (flight: number, locked: boolean) => void
  onGrade: (s: CalibrationSample) => void
  onEdit: (s: CalibrationSample) => void
  onDelete: (s: CalibrationSample) => void
}

/**
 * The lots on the table, a block a flight when there are several. Click a
 * lot to pick it, Shift-click for everything between, Cmd or Ctrl-click to
 * add or drop one; on a touchscreen "Select" puts a tick box on each. Picked
 * lots move to a flight from the bar at the bottom; their numbers stay. Once
 * the results are revealed the flights are final and nothing is picked.
 */
export function LotList(p: LotListProps) {
  const { samples, activeFlight, lockedFlights } = p
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [ticking, setTicking] = useState(false)
  const [moving, setMoving] = useState(false)
  const anchor = useRef<string | null>(null)
  const flights = flightsOf(samples)
  const several = flights.length > 1
  // Lots in screen order: by flight, then number.
  const shown = useMemo(() => flightsOf(samples).flatMap((f) => inFlight(samples, f)), [samples])
  const ids = shown.map((s) => s.id)

  // Lots deleted meanwhile drop out of the picks.
  useEffect(() => {
    setPicked((prev) => {
      const live = new Set(samples.map((s) => s.id))
      const next = new Set([...prev].filter((x) => live.has(x)))
      return next.size === prev.size ? prev : next
    })
  }, [samples])

  const clear = () => {
    setPicked(new Set())
    setTicking(false)
    anchor.current = null
  }

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const pick = (e: MouseEvent, id: string) => {
    if (p.frozen || onControl(e)) return
    if (e.shiftKey && anchor.current) {
      const range = rangeBetween(ids, anchor.current, id)
      setPicked((prev) => new Set(e.metaKey || e.ctrlKey ? [...prev, ...range] : range))
      return
    }
    anchor.current = id
    if (ticking || e.metaKey || e.ctrlKey) return toggle(id)
    // a plain click: this lot alone, or nothing when it was the only one
    setPicked((prev) => (prev.size === 1 && prev.has(id) ? new Set() : new Set([id])))
  }

  const pickFlight = (f: number) => {
    const mine = inFlight(samples, f).map((s) => s.id)
    setPicked((prev) => (mine.every((x) => prev.has(x)) ? new Set([...prev].filter((x) => !mine.includes(x))) : new Set([...prev, ...mine])))
  }

  const move = async (to: number | 'new') => {
    setMoving(true)
    const ok = await p.onMove([...picked], to)
    setMoving(false)
    if (ok) clear()
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && picked.size) clear()
  }

  const boxes = !p.frozen && (ticking || picked.size > 0)
  const pickedLots = samples.filter((s) => picked.has(s.id))
  const allIn = (f: number) => pickedLots.length > 0 && pickedLots.every((s) => flightOf(s) === f)
  // Lots in a locked flight stay put until it is unlocked.
  const lockedPick = pickedLots.map(flightOf).find((f) => lockedFlights.includes(f)) ?? null

  const row = (s: CalibrationSample, list: CalibrationSample[], k: number) => {
    const facts = lotFacts(s)
    const g = gradingSummary(s.grading)
    const on = picked.has(s.id)
    // Arrows swap with the next lot up or down the same flight.
    const swapWith = (other: CalibrationSample | undefined) => {
      if (!other) return
      const order = samples.map((x) => x.id)
      const a = order.indexOf(s.id)
      const b = order.indexOf(other.id)
      ;[order[a], order[b]] = [order[b], order[a]]
      p.onReorder(order)
    }
    return (
      <li
        key={s.id}
        data-picked={on || undefined}
        onClick={(e) => pick(e, s.id)}
        // Shift-click picks a range, not the text in between
        onMouseDown={(e) => e.shiftKey && e.preventDefault()}
        className={cn('flex cursor-default select-none flex-wrap items-center gap-3 px-3 py-2.5 transition-colors sm:px-4', on ? 'bg-primary/10' : 'hover:bg-muted/40')}
      >
        {boxes && (
          <button
            type="button"
            role="checkbox"
            aria-checked={on}
            aria-label={`Pick lot ${s.position}`}
            onClick={() => {
              anchor.current = s.id
              toggle(s.id)
            }}
            className={cn('grid h-5 w-5 shrink-0 place-items-center rounded border coarse:h-7 coarse:w-7', on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40 bg-background')}
          >
            {on && <Check className="h-3.5 w-3.5" />}
          </button>
        )}
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold tabular-nums">{s.position}</span>
        {p.photos?.[s.id]?.[0] && (
          <a href={p.photos[s.id][0].url} target="_blank" rel="noreferrer" aria-label={`Label photo of ${s.name}`} className="h-8 w-8 shrink-0 overflow-hidden rounded-md border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.photos[s.id][0].url} alt="" className="h-full w-full object-cover" />
          </a>
        )}
        <div className="min-w-[min(220px,70%)] flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-medium">{s.name}</span>
            {s.quality && <Badge variant="outline" className="font-normal">{s.quality}</Badge>}
          </p>
          {facts.length > 0 && <p className="text-sm text-muted-foreground">{facts.join(' · ')}</p>}
          <p className="text-xs text-muted-foreground">{g ?? 'Not graded'}</p>
        </div>
        {p.cuppers > 0 && (
          <span className="text-sm tabular-nums text-muted-foreground" title="Cuppers with a complete sheet">{p.complete(s.id)}/{p.cuppers} scored</span>
        )}
        {/* finger-sized on a touchscreen; on a phone the row's own line, the edit actions at the end */}
        <div className="flex items-center gap-1 max-sm:w-full max-sm:justify-end coarse:[&>*]:h-10 coarse:[&>[aria-label]]:w-10">
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Move up" disabled={k === 0} onClick={() => swapWith(list[k - 1])}>
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Move down" disabled={k === list.length - 1} onClick={() => swapWith(list[k + 1])}>
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => p.onGrade(s)}>{g ? 'Grading' : 'Grade'}</Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Edit lot" onClick={() => p.onEdit(s)}><Pencil className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label="Delete lot" onClick={() => p.onDelete(s)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </li>
    )
  }

  return (
    // Takes the focus a click on a lot leaves, for Escape, without a ring round the list.
    <div className="space-y-3 outline-none" tabIndex={-1} onKeyDown={onKey}>
      {samples.length > 1 && p.frozen && several && (
        <p className="text-xs text-muted-foreground">The results are out, so the flights are final. Hide the results to move lots between flights.</p>
      )}
      {samples.length > 1 && !p.frozen && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground coarse:hidden">
            {several ? 'Guests see the flight on the table and the ones before it. Lock a flight once it is cupped to make its scores final.' : 'Pick lots to split the table into flights: Shift-click for a run, ⌘ or Ctrl-click for one more.'}
          </p>
          <p className="hidden text-xs text-muted-foreground coarse:block">
            {several ? 'Guests see the flight on the table and the ones before it. Lock a flight to make its scores final.' : 'Select lots to split the table into flights.'}
          </p>
          <Button variant={ticking ? 'secondary' : 'outline'} size="sm" className="shrink-0 coarse:h-10" onClick={() => (ticking ? clear() : setTicking(true))}>
            {ticking ? <X className="mr-2 h-4 w-4" /> : <ListChecks className="mr-2 h-4 w-4" />}
            {ticking ? 'Done' : 'Select'}
          </Button>
        </div>
      )}

      {flights.map((f) => {
        const list = inFlight(samples, f)
        const onTable = f === activeFlight
        const all = list.every((s) => picked.has(s.id))
        const locked = lockedFlights.includes(f)
        return (
          <section key={f} aria-label={several ? `Flight ${f}` : undefined}>
            {(several || locked) && (
              <div className="flex min-h-9 flex-wrap items-center gap-2 px-1 pb-1.5">
                {boxes && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={all}
                    aria-label={`Pick every lot in flight ${f}`}
                    onClick={() => pickFlight(f)}
                    className={cn('grid h-5 w-5 shrink-0 place-items-center rounded border coarse:h-7 coarse:w-7', all ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40 bg-background')}
                  >
                    {all && <Check className="h-3.5 w-3.5" />}
                  </button>
                )}
                <h3 className="text-sm font-semibold">Flight {f}</h3>
                <span className="text-sm text-muted-foreground">{plural(list.length, 'lot')}</span>
                {locked && (
                  <Badge variant="secondary" className="gap-1 font-normal max-sm:px-1.5">
                    <Lock className="h-3 w-3" aria-hidden />
                    <span className="max-sm:sr-only">Locked</span>
                  </Badge>
                )}
                <span className="flex-1" />
                {several && (onTable ? (
                  <Badge className="bg-[#556b2f] font-normal text-white hover:bg-[#556b2f]">On the table</Badge>
                ) : (
                  <Button variant="ghost" size="sm" className="coarse:h-10" onClick={() => p.onActivate(f)}>
                    {f > activeFlight ? 'Serve this flight' : 'Back to this flight'}
                  </Button>
                ))}
                <Button
                  variant="ghost"
                  size="sm"
                  className="px-2.5 coarse:h-10"
                  title={locked ? 'Open the flight again: guests can change its scores and ranking' : 'Make the scores and ranking final: guests can see them but not change them'}
                  onClick={() => p.onLock(f, !locked)}
                >
                  {/* a phone keeps the row to one line: the word alone */}
                  {locked ? <LockOpen className="mr-1.5 h-4 w-4 max-sm:hidden" aria-hidden /> : <Lock className="mr-1.5 h-4 w-4 max-sm:hidden" aria-hidden />}
                  {locked ? 'Unlock' : 'Lock'}
                  <span className="sr-only">{` flight ${f}`}</span>
                </Button>
              </div>
            )}
            <ul className={cn('divide-y rounded-lg border bg-card', several && f > activeFlight && 'opacity-75')} aria-label={several ? `Lots in flight ${f}` : 'Lots'}>
              {list.map((s, k) => row(s, list, k))}
            </ul>
          </section>
        )
      })}

      {picked.size > 0 && !p.frozen && (
        <div
          role="toolbar"
          aria-label="Move the picked lots"
          className="sticky bottom-3 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border bg-background/95 px-3 py-2 shadow-lg backdrop-blur coarse:[&_button]:h-10"
        >
          <span className="text-sm font-medium tabular-nums">{plural(picked.size, 'lot')}</span>
          {lockedPick === null && <span className="text-sm text-muted-foreground">to</span>}
          {lockedPick !== null ? (
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              Unlock flight {lockedPick} to move its lots
            </span>
          ) : (
            <>
              {flights.map((f) => (
                <Button key={f} size="sm" variant="outline" disabled={moving || allIn(f) || lockedFlights.includes(f)} onClick={() => move(f)}>
                  {lockedFlights.includes(f) && <Lock className="mr-1 h-3 w-3" aria-label="locked" />}
                  Flight {f}
                </Button>
              ))}
              <Button size="sm" disabled={moving || picked.size === samples.length} onClick={() => move('new')}>
                New flight
              </Button>
            </>
          )}
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Clear the picks" onClick={clear}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  )
}
