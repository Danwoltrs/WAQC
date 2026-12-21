'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { BottomSheet, BottomSheetContent, BottomSheetDescription, BottomSheetTitle } from '@/components/ui/bottom-sheet'
import { cupRows } from '@/lib/calibration/cups'
import { addedDefectMax, cleanDefectName, defectKind, intensityChoices, markKind } from '@/lib/calibration/forms'
import { DEFECT_NAME_MAX, type CalibrationDefect, type CupDefect, type CupLayout, type DefectKind } from '@/lib/calibration/types'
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
  /** Defects this cupper added on other lots, offered again here. */
  added?: AddedDefect[]
  /** The intensities offered for a form defect, in order. Default: whole steps from 1 to its maximum. */
  intensityOptions?: (defect: CalibrationDefect) => number[]
  /** Offer the "add a defect" cell (and the typed-defect form). Default true. */
  allowAdd?: boolean
}

/** A defect a cupper added (not on the form), with the kind they chose. */
export interface AddedDefect {
  name: string
  kind: DefectKind
}

const FAULT = '#ef4444'
const TAINT = '#d97706'
const tint = (kind: DefectKind) => (kind === 'fault' ? FAULT : TAINT)

/** A line of the cup panel: a form defect, or one the cupper added with its kind. */
type DefectRow = { name: string; label: string; def?: CalibrationDefect; kind?: DefectKind }
type Cell = { type: 'defect'; row: DefectRow } | { type: 'add'; span: number }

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
        const color = d ? tint(markKind(defOf.get(d.defect), d)) : undefined
        return <span key={cup} className={cn('h-[7px] w-[7px] rounded-full', !d && 'border border-muted-foreground/40')} style={{ background: color }} />
      })}
    </span>
  )
}

/** 1…max: the added-defect strip's intensities. */
const upTo = (max: number) => Array.from({ length: max }, (_, k) => k + 1)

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
export function CupGrid({ cups, layout, defects, value, onChange, disabled, added = [], intensityOptions = intensityChoices, allowAdd = true }: CupGridProps) {
  const i = useI18n()
  const [open, setOpen] = useState<number | null>(null)
  // The defect showing its intensities; the "add a defect" cell and what is typed in it
  const [expanded, setExpanded] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<AddedDefect>({ name: '', kind: 'taint' })
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }
  useEffect(() => cancelClose, [])
  const byCup = new Map(value.map((d) => [d.cup, d] as const))
  const defOf = new Map(defects.map((d) => [d.name, d] as const))
  const addedMax = addedDefectMax(defects)

  const openCup = (cup: number) => {
    cancelClose()
    setExpanded(byCup.get(cup)?.defect ?? null)
    setAdding(false)
    setDraft({ name: '', kind: 'taint' })
    setOpen(cup)
  }
  const close = () => {
    cancelClose()
    setOpen(null)
  }

  const set = (cup: number, next: CupDefect | null) => {
    const rest = value.filter((d) => d.cup !== cup)
    onChange(next ? [...rest, next].sort((a, b) => a.cup - b.cup) : rest)
  }

  const initials = (name: string) => {
    const words = i.defect(name).split(/[\s/()（）]+/).filter(Boolean)
    const first = words[0] ?? ''
    // CJK names read best by their first two characters; Latin by initials.
    return /[\u3000-\u9fff]/.test(first) ? [...first].slice(0, 2).join('') : words.slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
  }

  // While the panel slides away it keeps showing the cup it had
  const shownRef = useRef<number | null>(null)
  if (open !== null) shownRef.current = open
  const shown = open ?? shownRef.current
  const current = shown !== null ? byCup.get(shown) ?? null : null

  // The form's defects, then the ones this cupper added (here or on other lots)
  const own = new Map<string, DefectKind>()
  for (const a of [...added, ...value.filter((d) => d.kind).map((d) => ({ name: d.defect, kind: d.kind! }))]) {
    if (!defOf.has(a.name) && !own.has(a.name)) own.set(a.name, a.kind)
  }
  const defectRows: DefectRow[] = [
    ...defects.map((d) => ({ name: d.name, label: i.defect(d.name), def: d })),
    ...[...own].map(([name, kind]) => ({ name, label: name, kind })),
  ]

  // Three to a line; "add a defect" fills what is left of the last one
  const cells: Cell[] = [...defectRows.map((row) => ({ type: 'defect' as const, row })), ...(allowAdd ? [{ type: 'add' as const, span: 3 - (defectRows.length % 3) }] : [])]
  const gridRows: Cell[][] = []
  let used = 3
  for (const c of cells) {
    const span = c.type === 'add' ? c.span : 1
    if (used + span > 3) { gridRows.push([]); used = 0 }
    gridRows[gridRows.length - 1].push(c)
    used += span
  }

  /** Save the cup, then let the panel slide away so the cup shows its colour. */
  const mark = (cup: number, next: CupDefect) => {
    set(cup, next)
    cancelClose()
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null
      setOpen(null)
    }, CLOSE_AFTER_MS)
  }
  const choose = (cup: number, row: DefectRow, intensity: number) =>
    mark(cup, row.def ? { cup, defect: row.name, intensity } : { cup, defect: row.name, intensity, kind: row.kind })

  /** A defect typed in: one on the form (any case) is that one; else it keeps the kind chosen. */
  const draftName = cleanDefectName(draft.name)
  const addAndChoose = (cup: number, intensity: number) => {
    if (!draftName) return
    const onForm = defects.find((d) => d.name.toLowerCase() === draftName.toLowerCase())
    mark(cup, onForm ? { cup, defect: onForm.name, intensity: Math.min(intensity, onForm.max_intensity) } : { cup, defect: draftName, intensity, kind: draft.kind })
  }
  const kindName = (k: DefectKind) => (k === 'fault' ? i.t('fault') : i.t('taint'))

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
    const color = d ? tint(markKind(defOf.get(d.defect), d)) : undefined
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

      <BottomSheet open={open !== null} onOpenChange={(o) => !o && close()}>
        <BottomSheetContent className="max-h-[88dvh] overflow-y-auto px-4 sm:px-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <BottomSheetTitle className="text-[16px] font-semibold">{shown !== null ? i.t('cup_n', { n: shown }) : ''}</BottomSheetTitle>
            <span className="flex items-center gap-3 text-[11px] text-muted-foreground" aria-hidden>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: TAINT }} />{i.t('taint')}</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: FAULT }} />{i.t('fault')}</span>
            </span>
          </div>
          <BottomSheetDescription className="sr-only">{i.t('cups_hint')}</BottomSheetDescription>
          {shown !== null && (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-[12px] border-[0.5px] border-border">
                {gridRows.map((cellsInRow, ri) => {
                  const openRow = cellsInRow.find((c): c is Extract<Cell, { type: 'defect' }> => c.type === 'defect' && expanded === c.row.name && !adding)?.row
                  const addHere = adding && cellsInRow.some((c) => c.type === 'add')
                  return (
                    <div key={ri} className={cn(ri > 0 && 'border-t-[0.5px] border-border')}>
                      <div className="grid grid-cols-3 divide-x-[0.5px] divide-border">
                        {cellsInRow.map((c) => {
                          if (c.type === 'add') {
                            return (
                              <button
                                key="+add"
                                type="button"
                                aria-expanded={adding}
                                onClick={() => { cancelClose(); setExpanded(null); setAdding((a) => !a) }}
                                className={cn('flex min-h-[48px] items-center gap-1.5 px-2.5 text-left text-[13px] font-medium leading-tight', adding && 'bg-muted/70')}
                                style={{ gridColumn: `span ${c.span} / span ${c.span}` }}
                              >
                                <Plus className="h-4 w-4 shrink-0" aria-hidden />
                                <span className="min-w-0">{i.t('add_defect')}</span>
                              </button>
                            )
                          }
                          const r = c.row
                          const isOpen = openRow?.name === r.name
                          const marked = current?.defect === r.name ? current : null
                          const markedKind = marked ? markKind(r.def, marked) : null
                          return (
                            <button
                              key={r.name}
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={marked && markedKind ? `${r.label}: ${marked.intensity}, ${kindName(markedKind)}` : r.kind ? `${r.label}, ${kindName(r.kind)}` : r.label}
                              onClick={() => { cancelClose(); setAdding(false); setExpanded(isOpen ? null : r.name) }}
                              className={cn('flex min-h-[48px] items-center gap-1.5 px-2.5 text-left', isOpen && 'bg-muted/70')}
                              style={markedKind && !isOpen ? { background: `${tint(markedKind)}14` } : undefined}
                            >
                              {r.kind && !marked && <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: tint(r.kind) }} aria-hidden />}
                              <span className="line-clamp-2 min-w-0 flex-1 break-words text-[13px] leading-tight">{r.label}</span>
                              {marked && markedKind && (
                                <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1.5 text-[12px] font-semibold tabular-nums text-white" style={{ background: tint(markedKind) }} aria-hidden>
                                  {marked.intensity}
                                </span>
                              )}
                            </button>
                          )
                        })}
                      </div>
                      {openRow && (
                        <div className="border-t-[0.5px] border-border bg-muted/70 px-3 pb-3 pt-2">
                          <p className="mb-1.5 text-[12px] text-muted-foreground">{openRow.label}</p>
                          <IntensityStrip
                            label={`${openRow.label}: ${i.t('intensity')}`}
                            values={openRow.def ? intensityOptions(openRow.def) : upTo(addedMax)}
                            wrap={openRow.def ? intensityOptions !== intensityChoices : false}
                            kindOf={(n) => (openRow.def ? defectKind(openRow.def, n) : openRow.kind ?? 'fault')}
                            value={current?.defect === openRow.name ? current.intensity : null}
                            onPick={(n) => choose(shown, openRow, n)}
                          />
                        </div>
                      )}
                      {addHere && (
                        <div className="space-y-2.5 border-t-[0.5px] border-border bg-muted/70 p-3">
                          <input
                            autoFocus
                            value={draft.name}
                            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                            maxLength={DEFECT_NAME_MAX}
                            placeholder={i.t('defect_name')}
                            aria-label={i.t('defect_name')}
                            className="h-10 w-full rounded-[10px] border-[0.5px] border-border bg-background px-3 text-[16px] outline-none focus:ring-2 focus:ring-[var(--cal-you)]/40"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div role="radiogroup" aria-label={`${i.t('taint')} / ${i.t('fault')}`} className="flex rounded-full border-[0.5px] border-border bg-background p-0.5">
                              {(['taint', 'fault'] as const).map((k) => {
                                const on = draft.kind === k
                                return (
                                  <button
                                    key={k}
                                    type="button"
                                    role="radio"
                                    aria-checked={on}
                                    onClick={() => setDraft((d) => ({ ...d, kind: k }))}
                                    className={cn('h-8 rounded-full px-3 text-[13px] font-medium', on ? 'text-white' : 'text-muted-foreground')}
                                    style={on ? { background: tint(k) } : undefined}
                                  >
                                    {kindName(k)}
                                  </button>
                                )
                              })}
                            </div>
                            <span className="text-[12px] text-muted-foreground">{i.t('pick_intensity')}</span>
                          </div>
                          <IntensityStrip
                            label={`${draftName ?? i.t('add_defect')}: ${i.t('intensity')}`}
                            values={upTo(addedMax)}
                            kindOf={() => draft.kind}
                            value={null}
                            disabled={!draftName}
                            onPick={(n) => addAndChoose(shown, n)}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => { set(shown, null); close() }} disabled={!current} className="h-10 flex-1 rounded-full border-[0.5px] border-border text-[14px] disabled:opacity-40">
                  {i.t('clear_cup')}
                </button>
                <button type="button" onClick={close} className="h-10 flex-1 rounded-full bg-[#556b2f] text-[14px] font-medium text-white">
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

/**
 * A defect's intensities on one line, each cell tinted amber (taint) or red
 * (fault); the chosen one filled. Choosing saves the cup.
 */
function IntensityStrip({ label, values, wrap, kindOf, value, onPick, disabled }: {
  label: string
  values: number[]
  /** Wrap after eight to a line (a long list of steps). */
  wrap?: boolean
  kindOf: (n: number) => DefectKind
  value: number | null
  onPick: (n: number) => void
  disabled?: boolean
}) {
  const i = useI18n()
  return (
    <div role="group" aria-label={label} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${wrap ? Math.min(8, values.length) : values.length}, minmax(0, 1fr))` }}>
      {values.map((n) => {
        const kind = kindOf(n)
        const c = tint(kind)
        const on = value === n
        return (
          <button
            key={n}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            aria-label={`${n}, ${kind === 'fault' ? i.t('fault') : i.t('taint')}`}
            onClick={() => onPick(n)}
            className="h-9 rounded-[8px] border text-[14px] font-semibold tabular-nums disabled:opacity-40"
            style={on ? { background: c, borderColor: c, color: '#fff' } : { background: `${c}14`, borderColor: `${c}66` }}
          >
            {n}
          </button>
        )
      })}
    </div>
  )
}
