'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BottomSheet, BottomSheetContent, BottomSheetDescription, BottomSheetTitle } from '@/components/ui/bottom-sheet'
import { cupRows } from '@/lib/calibration/cups'
import { defectKind, intensityChoices } from '@/lib/calibration/forms'
import type { CalibrationDefect, CupDefect, CupLayout } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'

export interface CupGridProps {
  cups: number
  /** How the cups stand on the table; the phone mirrors it, an upright line drawn sideways. */
  layout: CupLayout
  defects: CalibrationDefect[]
  value: CupDefect[]
  onChange: (v: CupDefect[]) => void
  disabled?: boolean
}

const FAULT = '#ef4444'
const TAINT = '#d97706'

/** How long the chosen intensity stays in view before the panel slides away. */
const CLOSE_AFTER_MS = 350

/**
 * A dot per cup, filled amber or red where a defect is marked: the closed
 * cup drawer's at-a-glance summary.
 */
export function CupDots({ cups, defects, value }: { cups: number; defects: CalibrationDefect[]; value: CupDefect[] }) {
  const byCup = new Map(value.map((d) => [d.cup, d] as const))
  const defOf = new Map(defects.map((d) => [d.name, d] as const))
  return (
    <span className="flex items-center gap-[3px]">
      {Array.from({ length: cups }, (_, k) => k + 1).map((cup) => {
        const d = byCup.get(cup)
        const color = d ? (defectKind(defOf.get(d.defect), d.intensity) === 'fault' ? FAULT : TAINT) : undefined
        return <span key={cup} className={cn('h-[7px] w-[7px] rounded-full', !d && 'border border-muted-foreground/40')} style={{ background: color }} />
      })}
    </span>
  )
}

/** Width assumed before the phone is measured: a 390 px phone less the page padding. */
const ASSUMED_WIDTH = 358

/**
 * The cups of the lot as circles, laid out as they stand on the table: one
 * row, two rows or a triangle. An upright line is drawn sideways, as a row,
 * so it never runs down the page. The circles shrink until the widest row
 * fits the phone, twelve across included. A clean cup shows its number; a
 * marked cup is filled (amber for a taint, red for a fault) with the defect's
 * initials and the intensity, and its number on a badge while there is room,
 * so the state never rests on colour alone. Tapping a cup opens the defect
 * panel.
 */
export function CupGrid({ cups, layout, defects, value, onChange, disabled }: CupGridProps) {
  const i = useI18n()
  const [open, setOpen] = useState<number | null>(null)
  // The defect type tapped in the panel, held until an intensity is picked
  const [pick, setPick] = useState<string | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }
  useEffect(() => cancelClose, [])
  const openCup = (cup: number) => {
    cancelClose()
    setPick(null)
    setOpen(cup)
  }
  const close = () => {
    cancelClose()
    setOpen(null)
  }
  const byCup = new Map(value.map((d) => [d.cup, d] as const))
  const defOf = new Map(defects.map((d) => [d.name, d] as const))

  const set = (cup: number, next: CupDefect | null) => {
    const rest = value.filter((d) => d.cup !== cup)
    onChange(next ? [...rest, next].sort((a, b) => a.cup - b.cup) : rest)
  }

  const initials = (name: string) => {
    const words = i.defect(name).split(/[\s/()（）]+/).filter(Boolean)
    const first = words[0] ?? ''
    // CJK names read best by their first two characters; Latin by initials.
    return /[　-鿿]/.test(first) ? [...first].slice(0, 2).join('') : words.slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
  }

  // While the panel slides away it keeps showing the cup it had
  const shownRef = useRef<number | null>(null)
  if (open !== null) shownRef.current = open
  const shown = open ?? shownRef.current
  const current = shown !== null ? byCup.get(shown) ?? null : null
  const chosen = pick ?? current?.defect ?? null
  const chosenDef = chosen ? defOf.get(chosen) : undefined

  /** Save the cup with this intensity, then let the panel slide away so the cup shows its colour. */
  const choose = (cup: number, intensity: number) => {
    if (!chosen) return
    set(cup, { cup, defect: chosen, intensity })
    cancelClose()
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null
      setOpen(null)
    }, CLOSE_AFTER_MS)
  }

  /** Done: a new type on a marked cup keeps its intensity; a type with no intensity yet is dropped. */
  const done = () => {
    if (shown !== null && current && pick && pick !== current.defect) {
      const def = defOf.get(pick)
      set(shown, { cup: shown, defect: pick, intensity: Math.min(current.intensity, def?.max_intensity ?? current.intensity) })
    }
    close()
  }

  // The row width, measured, so the circles can share it
  const boxRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(ASSUMED_WIDTH)
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const rows = cupRows(cups, layout === 'column' ? 'row' : layout)
  const widest = Math.max(1, ...rows.map((r) => r.length))
  const gap = widest >= 11 ? 2 : widest >= 9 ? 4 : widest >= 7 ? 6 : 10
  const size = Math.max(20, Math.min(52, Math.floor((width - 4 - (widest - 1) * gap) / widest)))
  // Big enough for initials over the intensity and a number badge
  const roomy = size >= 38
  const px = (ratio: number, max: number) => `${Math.min(max, Math.round(size * ratio))}px`

  const circle = (cup: number) => {
    const d = byCup.get(cup)
    const kind = d ? defectKind(defOf.get(d.defect), d.intensity) : null
    const color = kind === 'fault' ? FAULT : kind === 'taint' ? TAINT : undefined
    return (
      <button
        key={cup}
        type="button"
        disabled={disabled}
        onClick={() => openCup(cup)}
        aria-label={`${i.t('cup_n', { n: cup })}: ${d ? `${i.defect(d.defect)} ${d.intensity}` : i.t('clean')}`}
        aria-current={open === cup || undefined}
        className={cn(
          'relative flex shrink-0 flex-col items-center justify-center rounded-full font-semibold leading-none tabular-nums transition-transform active:scale-95 disabled:opacity-60',
          d ? 'text-white' : 'border-[1.5px] border-border bg-background text-muted-foreground',
          open === cup && 'ring-2 ring-foreground ring-offset-2 ring-offset-background',
        )}
        style={{ width: size, height: size, background: color }}
      >
        {!d ? (
          <span style={{ fontSize: px(0.4, 16) }}>{cup}</span>
        ) : roomy ? (
          <>
            <span style={{ fontSize: px(0.24, 12) }}>{initials(d.defect)}</span>
            <span className="mt-[2px]" style={{ fontSize: px(0.36, 16) }}>{d.intensity}</span>
            <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-background px-[3px] text-[9px] text-foreground shadow-sm ring-1 ring-border">{cup}</span>
          </>
        ) : (
          <span style={{ fontSize: px(0.32, 12) }}>{initials(d.defect)}{d.intensity}</span>
        )}
      </button>
    )
  }

  return (
    <div>
      <div ref={boxRef} role="group" aria-label={i.t('cups')} data-layout={layout} className="flex flex-col items-center py-1" style={{ gap }}>
        {rows.map((row) => (
          <div key={row[0]} className="flex" style={{ gap }}>
            {row.map(circle)}
          </div>
        ))}
      </div>

      <BottomSheet open={open !== null} onOpenChange={(o) => !o && done()}>
        <BottomSheetContent className="max-h-[88dvh] overflow-y-auto px-5">
          <BottomSheetTitle className="mb-4 text-[16px] font-semibold">{shown !== null ? i.t('cup_n', { n: shown }) : ''}</BottomSheetTitle>
          <BottomSheetDescription className="sr-only">{i.t('cups_hint')}</BottomSheetDescription>
          {shown !== null && (
            <div className="space-y-5">
              <div>
                <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{i.t('defect')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {defects.map((def) => {
                    const active = chosen === def.name
                    return (
                      <button
                        key={def.name}
                        type="button"
                        aria-pressed={active}
                        onClick={() => { cancelClose(); setPick(def.name) }}
                        className={cn('min-h-[40px] rounded-full border-[0.5px] border-border px-3 text-[13px]', active ? 'border-transparent bg-foreground text-background' : 'bg-background')}
                      >
                        {i.defect(def.name)}
                      </button>
                    )
                  })}
                </div>
              </div>
              {chosenDef && (
                <div>
                  <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{i.t('intensity')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {intensityChoices(chosenDef).map((n) => {
                      const kind = defectKind(chosenDef, n)
                      const active = current?.defect === chosen && current.intensity === n
                      return (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={active}
                          onClick={() => choose(shown, n)}
                          className={cn('flex h-12 min-w-12 flex-col items-center justify-center rounded-[12px] border-[0.5px] border-border px-2', active ? 'border-transparent text-white' : 'bg-background')}
                          style={active ? { background: kind === 'fault' ? FAULT : TAINT } : undefined}
                        >
                          <span className="text-[16px] font-semibold tabular-nums">{n}</span>
                          <span className={cn('text-[9px] uppercase', active ? 'text-white/90' : 'text-muted-foreground')}>{kind === 'fault' ? i.t('fault') : i.t('taint')}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => { set(shown, null); close() }} disabled={!current} className="h-11 flex-1 rounded-full border-[0.5px] border-border text-[14px] disabled:opacity-40">
                  {i.t('clear_cup')}
                </button>
                <button type="button" onClick={done} className="h-11 flex-1 rounded-full bg-[#556b2f] text-[14px] font-medium text-white">
                  {i.t('done')}
                </button>
              </div>
            </div>
          )}
        </BottomSheetContent>
      </BottomSheet>
    </div>
  )
}
