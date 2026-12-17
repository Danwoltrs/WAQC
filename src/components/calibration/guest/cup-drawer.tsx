'use client'

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface CupDrawerProps {
  /** Name of the drawer, shown on its handle. */
  label: string
  /** What the closed drawer shows beside its name, such as a dot per cup. */
  summary?: ReactNode
  children: ReactNode
}

/** How far a drag must travel, in px, to open or close the drawer. */
const DRAG_TO_SWITCH = 24

/**
 * A drawer pinned to the bottom of the page, just above the tab bar
 * (`--cal-dock`), with a thin line on top. Closed, only its handle shows:
 * the name and the summary. Dragging the handle up opens it, down closes it,
 * and a tap switches it. It stays in reach while the page underneath
 * scrolls; the page leaves room for the closed handle at its end.
 */
export function CupDrawer({ label, summary, children }: CupDrawerProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<HTMLDivElement>(null)
  const [heights, setHeights] = useState({ panel: 0, handle: 0 })
  useLayoutEffect(() => {
    const panel = panelRef.current
    const handle = handleRef.current
    if (!panel || !handle) return
    const measure = () => setHeights({ panel: panel.offsetHeight, handle: handle.offsetHeight })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(panel)
    return () => ro.disconnect()
  }, [])

  // The drag in progress: where it started and how far it has gone
  const start = useRef<number | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const closedY = Math.max(0, heights.panel - heights.handle)
  const baseY = open ? 0 : closedY
  const y = drag === null ? baseY : Math.min(closedY, Math.max(0, baseY + drag))

  const end = () => {
    if (start.current === null) return
    const dy = drag ?? 0
    start.current = null
    setDrag(null)
    if (Math.abs(dy) < 6) setOpen((o) => !o)
    else if (dy <= -DRAG_TO_SWITCH) setOpen(true)
    else if (dy >= DRAG_TO_SWITCH) setOpen(false)
  }

  return (
    <div
      ref={panelRef}
      className={cn(
        'fixed inset-x-0 z-[15] mx-auto w-full max-w-[760px] rounded-t-[18px] border-t-[0.5px] border-border bg-background shadow-[0_-6px_20px_rgba(0,0,0,0.07)]',
        drag === null && 'transition-transform duration-200 ease-out',
        !heights.panel && 'invisible',
      )}
      style={{ bottom: 'var(--cal-dock, 0px)', transform: `translateY(${y}px)` }}
    >
      <div
        ref={handleRef}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        onPointerDown={(e) => {
          start.current = e.clientY
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => { if (start.current !== null) setDrag(e.clientY - start.current) }}
        onPointerUp={end}
        onPointerCancel={() => { start.current = null; setDrag(null) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o) }
        }}
        className="cursor-grab touch-none select-none rounded-t-[18px] px-4 pb-2.5 pt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing"
      >
        <div className="mx-auto h-[3px] w-9 rounded-full bg-foreground/20" />
        <div className="mt-2 flex items-center justify-center gap-2.5">
          <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
          {summary && <span aria-hidden className={cn('transition-opacity duration-200', open && 'opacity-0')}>{summary}</span>}
        </div>
      </div>
      <div id={id} inert={!open} className="px-4 pb-4">
        {children}
      </div>
    </div>
  )
}
