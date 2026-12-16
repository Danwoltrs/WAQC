'use client'

import { useEffect, useRef, useState } from 'react'
import { BottomSheet, BottomSheetContent, BottomSheetDescription, BottomSheetTitle } from '@/components/ui/bottom-sheet'
import { defectKind, intensityChoices } from '@/lib/calibration/forms'
import type { CalibrationDefect, CupDefect, CupLayout } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { CupRows } from '../cup-rows'
import { useI18n } from '../i18n-context'

export interface CupGridProps {
  cups: number
  /** How the cups stand on the table; the grid mirrors it. */
  layout: CupLayout
  defects: CalibrationDefect[]
  value: CupDefect[]
  onChange: (v: CupDefect[]) => void
  disabled?: boolean
}

const FAULT = '#ef4444'
const TAINT = '#d97706'

/**
 * Every cup of the lot as a tappable bowl, laid out as on the table. A clean cup is an empty ring; a
 * marked cup is filled (amber for a taint, red for a fault) and always
 * carries its intensity and the defect's initials, so the state never rests
 * on colour alone.
 */
/** How long the chosen intensity stays in view before the panel slides away. */
const CLOSE_AFTER_MS = 350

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

  return (
    <div>
      <CupRows cups={cups} layout={layout}>
        {(cup) => {
          const d = byCup.get(cup)
          const kind = d ? defectKind(defOf.get(d.defect), d.intensity) : null
          const color = kind === 'fault' ? FAULT : kind === 'taint' ? TAINT : undefined
          return (
            <button
              type="button"
              disabled={disabled}
              onClick={() => openCup(cup)}
              aria-label={`${i.t('cup_n', { n: cup })}: ${d ? `${i.defect(d.defect)} ${d.intensity}` : i.t('clean')}`}
              className={cn(
                'relative flex h-full w-full flex-col items-center justify-center rounded-full border-2 text-[11px] font-semibold leading-tight transition-transform active:scale-95 disabled:opacity-60',
                d ? 'border-transparent text-white' : 'border-border bg-background text-muted-foreground',
              )}
              style={d ? { background: color } : undefined}
            >
              {d ? (
                <>
                  <span className="text-[12px]">{initials(d.defect)}</span>
                  <span className="text-[15px] tabular-nums">{d.intensity}</span>
                </>
              ) : (
                <span className="text-[15px] tabular-nums">{cup}</span>
              )}
              {d && <span className="absolute -top-1.5 -right-1.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-background text-[9px] text-foreground shadow ring-1 ring-border">{cup}</span>}
            </button>
          )
        }}
      </CupRows>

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
