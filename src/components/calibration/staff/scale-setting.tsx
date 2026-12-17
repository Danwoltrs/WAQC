'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, Plus, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { cleanScale, presetTargets, sameScale, scaleSummary } from '@/lib/calibration/forms'
import { NUMBER_PRESETS, WORD_PRESETS, type ScalePreset } from '@/lib/calibration/scale-presets'
import { SCALE_STEPS, type ChosenScale, type ScaleChoice } from '@/lib/calibration/types'
import { scoreStep, type AttributeScaleType, type NumericScale, type WordingScale } from '@/types/attribute-scales'
import type { AttributeWithScale } from '@/types/cupping-templates'
import { cn } from '@/lib/utils'

const fmt = (n: number) => String(Math.round(n * 100) / 100)
const stepLabel = (s: number) => (s === 1 ? 'whole' : fmt(s))

const words = (labels: string[]): WordingScale => ({
  type: 'wording',
  exact: true,
  options: labels.map((label, k) => ({ label, value: k + 1, display_order: k })),
})

const wordList = (s: WordingScale) => [...s.options].sort((a, b) => a.value - b.value).map((o) => o.label)

/** Why a scale cannot be saved yet, in a sentence; null when it can. */
export function scaleProblem(scale: ChosenScale): string | null {
  if (scale.type === 'numeric') {
    if (!(scale.max > scale.min)) return 'The top of the scale must be above the bottom.'
    if (scale.min < 0 || scale.max > 100) return 'Keep the scale between 0 and 100.'
    if (!cleanScale(scale)) return `${fmt(scale.min)} to ${fmt(scale.max)} does not land on a step of ${fmt(scale.increment)}.`
    return null
  }
  const filled = scale.options.map((o) => o.label.trim()).filter(Boolean)
  if (filled.length < 2) return 'A word scale needs at least two words.'
  if (filled.length < scale.options.length) return 'Fill in or remove the empty word.'
  if (new Set(filled.map((w) => w.toLowerCase())).size !== filled.length) return 'Each word can be used once.'
  return null
}

/** The first scale that cannot be saved, named by its attribute; null when all can. */
export function scalesProblem(value: ScaleChoice[]): string | null {
  for (const c of value) {
    const p = scaleProblem(c.scale)
    if (p) return `${c.attribute}: ${p}`
  }
  return null
}

/** The scales as the API takes them: only the form's scored attributes, cleaned, in the form's order. */
export function scalesToSend(value: ScaleChoice[], attributes: AttributeWithScale[] | null | undefined): ScaleChoice[] {
  const byName = new Map(value.map((c) => [c.attribute, c.scale] as const))
  return (attributes ?? [])
    .filter((a) => a.scale.type !== 'boolean' && byName.has(a.attribute))
    .map((a) => ({ attribute: a.attribute, scale: cleanScale(byName.get(a.attribute)) }))
    .filter((c): c is ScaleChoice => c.scale !== null)
}

/**
 * The scales to keep when the form changes: one scale set for the whole
 * form moves to the new form's attributes; otherwise those with the same
 * name keep theirs.
 */
export function carryScales(value: ScaleChoice[], from: AttributeWithScale[] | null | undefined, to: AttributeWithScale[]): ScaleChoice[] {
  if (!value.length) return []
  const first = value[0].scale
  const wholeForm = !!from && value.every((c) => sameScale(c.scale, first)) && presetTargets({ attributes: from }, first.type).every((n) => value.some((c) => c.attribute === n))
  if (wholeForm) return presetTargets({ attributes: to }, first.type).map((attribute) => ({ attribute, scale: first }))
  const names = new Set(to.filter((a) => a.scale.type !== 'boolean').map((a) => a.attribute))
  return value.filter((c) => names.has(c.attribute))
}

/** A form's scale as one a setup can edit: exact, in a step the setup offers. */
function editable(scale: AttributeScaleType): ChosenScale {
  if (scale.type === 'wording') return words(wordList(scale))
  if (scale.type === 'numeric') {
    const step = scoreStep(scale) ?? scale.increment
    const increment = (SCALE_STEPS as readonly number[]).includes(step) ? step : 1
    return { type: 'numeric', min: scale.min, max: scale.max, increment, exact: true }
  }
  return NUMBER_PRESETS[0].scale
}

/** A number box that lets the field be empty while typing. */
function NumberBox({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    if (Number(text) !== value) setText(String(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <Input
      type="number"
      inputMode="decimal"
      min={0}
      max={100}
      step="any"
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(n)
      }}
      className="h-9 w-20 bg-background text-center tabular-nums"
    />
  )
}

function presetDetail(p: ScalePreset): string {
  return p.scale.type === 'numeric' ? stepLabel(p.scale.increment) : `${p.scale.options.length} words`
}

/** The ready-made scales as chips, numbers on one line and words on the next. */
function PresetChips({ active, onPick }: { active: (p: ScalePreset) => boolean; onPick: (p: ScalePreset) => void }) {
  const group = (title: string, list: ScalePreset[]) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-16 shrink-0 text-xs text-muted-foreground">{title}</span>
      {list.map((p) => {
        const on = active(p)
        return (
          <button
            key={p.id}
            type="button"
            aria-pressed={on}
            title={scaleSummary(p.scale)}
            onClick={() => onPick(p)}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs transition-colors',
              on ? 'border-foreground bg-foreground text-background' : 'bg-background hover:bg-muted',
            )}
          >
            <span className="font-medium tabular-nums">{p.name}</span>
            <span className={cn('ml-1.5 tabular-nums', on ? 'text-background/70' : 'text-muted-foreground')}>{presetDetail(p)}</span>
          </button>
        )
      })}
    </div>
  )
  return (
    <div className="space-y-1.5">
      {group('Numbers', NUMBER_PRESETS)}
      {group('Words', WORD_PRESETS)}
    </div>
  )
}

/** One attribute's scale: a ready-made one, numbers with their step, or words. */
function ScaleEditor({ own, scale, onChange, onReset, numericStart }: {
  /** The form's own scale for this attribute. */
  own: AttributeScaleType
  /** The scale set here; null while the attribute keeps the form's. */
  scale: ChosenScale | null
  onChange: (s: ChosenScale) => void
  onReset: () => void
  numericStart: NumericScale
}) {
  const shown: ChosenScale = scale ?? editable(own)
  // Remember the other kind's draft, so flipping back and forth loses nothing.
  const [numDraft, setNumDraft] = useState<NumericScale>(shown.type === 'numeric' ? shown : numericStart)
  const [wordDraft, setWordDraft] = useState<WordingScale>(shown.type === 'wording' ? shown : (WORD_PRESETS[0].scale as WordingScale))
  const set = (s: ChosenScale) => {
    if (s.type === 'numeric') setNumDraft(s)
    else setWordDraft(s)
    onChange(s)
  }
  const problem = scale ? scaleProblem(scale) : null
  const list = shown.type === 'wording' ? wordList(shown) : []

  return (
    <div className="space-y-3">
      <PresetChips active={(p) => !!scale && sameScale(scale, p.scale)} onPick={(p) => set(p.scale)} />

      <div className="space-y-2.5 rounded-md border bg-background p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented<ChosenScale['type']>
            aria-label="Kind of scale"
            size="sm"
            value={shown.type}
            onValueChange={(t) => set(t === 'numeric' ? numDraft : wordDraft)}
            options={[
              { value: 'numeric', label: 'Numbers' },
              { value: 'wording', label: 'Words' },
            ]}
          />
          {scale && (
            <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={onReset}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />Form&apos;s scale, {scaleSummary(own)}
            </Button>
          )}
        </div>

        {shown.type === 'numeric' ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">From</span>
            <NumberBox label="Lowest score" value={shown.min} onChange={(n) => set({ ...shown, min: n })} />
            <span className="text-muted-foreground">to</span>
            <NumberBox label="Highest score" value={shown.max} onChange={(n) => set({ ...shown, max: n })} />
            <span className="ml-1 text-muted-foreground">in</span>
            <Segmented<string>
              aria-label="Step"
              size="sm"
              value={String(shown.increment)}
              onValueChange={(s) => set({ ...shown, increment: Number(s) })}
              options={SCALE_STEPS.map((s) => ({ value: String(s), label: s === 1 ? 'Whole points' : fmt(s) }))}
            />
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Lowest first. Cuppers pick a word; averages are worked out on 1 to {list.length}.</p>
            <ol className="grid gap-1.5 sm:grid-cols-2">
              {list.map((w, k) => (
                <li key={k} className="flex items-center gap-1.5">
                  <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{k + 1}</span>
                  <Input
                    value={w}
                    maxLength={40}
                    aria-label={`Word ${k + 1}`}
                    onChange={(e) => set(words(list.map((x, j) => (j === k ? e.target.value : x))))}
                    className="h-9"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label={`Remove ${w || `word ${k + 1}`}`}
                    disabled={list.length <= 2}
                    onClick={() => set(words(list.filter((_, j) => j !== k)))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ol>
            {list.length < 10 && (
              <Button type="button" variant="outline" size="sm" onClick={() => set(words([...list, '']))}>
                <Plus className="mr-1.5 h-4 w-4" />Add a word
              </Button>
            )}
          </div>
        )}
        {problem && <p className="text-xs text-destructive">{problem}</p>}
      </div>
    </div>
  )
}

export interface ScaleSettingProps {
  /** The chosen form's attributes on their own scales; null while the forms load. */
  attributes: AttributeWithScale[] | null
  /** The scales set here, one per attribute that does not keep the form's. */
  value: ScaleChoice[]
  onChange: (v: ScaleChoice[]) => void
  disabled?: boolean
}

/**
 * The session's scales. A ready-made scale for the whole form in one click,
 * then every attribute on its own line: open one to give it a ready-made
 * scale, its own numbers and step (whole points, halves or quarters), or a
 * list of words, or to take the form's scale back. Yes / no attributes keep
 * theirs.
 */
export function ScaleSetting({ attributes, value, onChange, disabled }: ScaleSettingProps) {
  const [openRow, setOpenRow] = useState<string | null>(null)
  const scored = (attributes ?? []).filter((a) => a.scale.type !== 'boolean')
  const fixed = (attributes ?? []).filter((a) => a.scale.type === 'boolean')
  const byName = new Map(value.map((c) => [c.attribute, c.scale] as const))
  const firstNumeric = scored.find((a) => a.scale.type === 'numeric')
  const numericStart = (firstNumeric ? editable(firstNumeric.scale) : NUMBER_PRESETS[4].scale) as NumericScale

  const setOne = (attribute: string, scale: ChosenScale | null) => {
    const next = new Map(byName)
    if (scale) next.set(attribute, scale)
    else next.delete(attribute)
    // Keep the form's order.
    onChange(scored.filter((a) => next.has(a.attribute)).map((a) => ({ attribute: a.attribute, scale: next.get(a.attribute)! })))
  }
  const applyAll = (p: ScalePreset) => {
    const targets = new Set(presetTargets({ attributes: scored }, p.scale.type))
    const next = new Map(byName)
    for (const a of scored) if (targets.has(a.attribute)) next.set(a.attribute, p.scale)
    onChange(scored.filter((a) => next.has(a.attribute)).map((a) => ({ attribute: a.attribute, scale: next.get(a.attribute)! })))
  }
  const allOn = (p: ScalePreset) => {
    const targets = presetTargets({ attributes: scored }, p.scale.type)
    return targets.length > 0 && targets.every((n) => {
      const s = byName.get(n)
      return !!s && sameScale(s, p.scale)
    })
  }
  const wordsKept = scored.filter((a) => a.scale.type === 'wording').map((a) => a.attribute)

  if (attributes === null) return <p className="text-xs text-muted-foreground">Loading the form…</p>

  return (
    <fieldset disabled={disabled} className={cn('space-y-3', disabled && 'opacity-70')}>
      <div className="space-y-2.5 rounded-lg border p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">Ready-made, for the whole form</span>
          {value.length > 0 && (
            <Button type="button" variant="ghost" size="sm" className="-my-1 h-7 text-xs" onClick={() => onChange([])}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />Form&apos;s own scales
            </Button>
          )}
        </div>
        <PresetChips active={allOn} onPick={applyAll} />
        {wordsKept.length > 0 && (
          <p className="text-xs text-muted-foreground">Numbers leave {wordsKept.join(', ')} on {wordsKept.length === 1 ? 'its' : 'their'} words; words change every attribute.</p>
        )}
      </div>

      <ul className="divide-y rounded-lg border">
        {scored.map((a) => {
          const set = byName.get(a.attribute) ?? null
          const open = openRow === a.attribute
          const problem = set ? scaleProblem(set) : null
          return (
            <li key={a.attribute}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenRow(open ? null : a.attribute)}
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/40"
              >
                <span className="min-w-0 flex-1 font-medium leading-tight">{a.attribute}</span>
                {problem && <span className="text-[11px] text-destructive">Check the scale</span>}
                <span className={cn('shrink-0 text-right text-xs tabular-nums', set ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                  {scaleSummary(set ?? a.scale)}
                </span>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
              </button>
              {open && (
                <div className="border-t bg-muted/30 px-3 py-3">
                  <ScaleEditor
                    own={a.scale}
                    scale={set}
                    numericStart={numericStart}
                    onChange={(s) => setOne(a.attribute, s)}
                    onReset={() => setOne(a.attribute, null)}
                  />
                </div>
              )}
            </li>
          )
        })}
        {fixed.map((a) => (
          <li key={a.attribute} className="flex items-center gap-3 px-3 py-2 text-sm text-muted-foreground">
            <span className="min-w-0 flex-1 leading-tight">{a.attribute}</span>
            <span className="shrink-0 text-xs">{scaleSummary(a.scale)}</span>
            <span className="w-4 shrink-0" aria-hidden />
          </li>
        ))}
      </ul>
    </fieldset>
  )
}
