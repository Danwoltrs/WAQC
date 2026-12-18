'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, Plus, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cleanAttributeName, cleanScale, presetTargets, sameScale, scaleSummary } from '@/lib/calibration/forms'
import { NUMBER_PRESETS, SCALE_PRESETS, WORD_PRESETS, type ScalePreset } from '@/lib/calibration/scale-presets'
import { MAX_ADDED, SCALE_STEPS, type ChosenScale, type FormChanges, type ScaleChoice } from '@/lib/calibration/types'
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

/** What a setup has changed on its form; nothing yet for a new session. */
export const NO_CHANGES: FormChanges = { scales: [], removed: [], added: [] }

/** Why the changes cannot be saved yet, in a sentence; null when they can. */
export function changesProblem(value: FormChanges, attributes: AttributeWithScale[] | null | undefined): string | null {
  const out = new Set(value.removed)
  if (attributes && attributes.filter((a) => !out.has(a.attribute)).length + value.added.length === 0) return 'Keep at least one attribute.'
  const live = new Set([...(attributes ?? []).filter((a) => !out.has(a.attribute)).map((a) => a.attribute), ...value.added])
  for (const c of value.scales) {
    if (!live.has(c.attribute)) continue
    const p = scaleProblem(c.scale)
    if (p) return `${c.attribute}: ${p}`
  }
  return null
}

/**
 * The changes as the API takes them: scales only on attributes still on the
 * form (yes / no ones keep theirs) and on the added ones, cleaned, in order.
 */
export function changesToSend(value: FormChanges, attributes: AttributeWithScale[] | null | undefined): FormChanges {
  const byName = new Map(value.scales.map((c) => [c.attribute, c.scale] as const))
  const base = (attributes ?? []).filter((a) => !value.removed.includes(a.attribute))
  const names = [...base.filter((a) => a.scale.type !== 'boolean').map((a) => a.attribute), ...value.added]
  const scales = names
    .filter((n) => byName.has(n))
    .map((n) => ({ attribute: n, scale: cleanScale(byName.get(n)) }))
    .filter((c): c is ScaleChoice => c.scale !== null)
  return { scales, removed: value.removed.filter((n) => (attributes ?? []).some((a) => a.attribute === n)), added: value.added }
}

/**
 * The changes to keep when the form changes: one scale set for the whole
 * form moves to the new form's attributes, otherwise those with the same
 * name keep theirs; attributes left out stay out where the new form has
 * them; added attributes stay.
 */
export function carryChanges(value: FormChanges, from: AttributeWithScale[] | null | undefined, to: AttributeWithScale[]): FormChanges {
  const addedScales = value.scales.filter((c) => value.added.includes(c.attribute))
  const own = value.scales.filter((c) => !value.added.includes(c.attribute))
  let scales: ScaleChoice[] = []
  if (own.length) {
    const first = own[0].scale
    const kept = (from ?? []).filter((a) => !value.removed.includes(a.attribute))
    const wholeForm = !!from && own.every((c) => sameScale(c.scale, first)) && presetTargets({ attributes: kept }, first.type).every((n) => own.some((c) => c.attribute === n))
    if (wholeForm) scales = presetTargets({ attributes: to }, first.type).map((attribute) => ({ attribute, scale: first }))
    else {
      const names = new Set(to.filter((a) => a.scale.type !== 'boolean').map((a) => a.attribute))
      scales = own.filter((c) => names.has(c.attribute))
    }
  }
  const toNames = new Set(to.map((a) => a.attribute.toLowerCase()))
  // An added attribute the new form already has is simply the form's own now
  const added = value.added.filter((n) => !toNames.has(n.toLowerCase()))
  return {
    scales: [...scales, ...addedScales.filter((c) => added.includes(c.attribute))],
    removed: value.removed.filter((n) => to.some((a) => a.attribute === n)),
    added,
  }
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

/**
 * The ready-made scales in one dropdown, numbers then words. It shows the
 * preset in use; otherwise the placeholder says what is set instead.
 */
function PresetSelect({ active, onPick, placeholder, label }: {
  active: (p: ScalePreset) => boolean
  onPick: (p: ScalePreset) => void
  placeholder: string
  label: string
}) {
  const current = SCALE_PRESETS.find(active)
  const group = (title: string, list: ScalePreset[]) => (
    <SelectGroup>
      <SelectLabel className="text-xs font-medium text-muted-foreground">{title}</SelectLabel>
      {list.map((p) => (
        <SelectItem key={p.id} value={p.id} title={scaleSummary(p.scale)}>
          <span className="font-medium tabular-nums">{p.name}</span>
          <span className="ml-2 tabular-nums text-muted-foreground">{presetDetail(p)}</span>
        </SelectItem>
      ))}
    </SelectGroup>
  )
  return (
    <Select
      value={current?.id ?? ''}
      onValueChange={(id) => {
        const p = SCALE_PRESETS.find((x) => x.id === id)
        if (p) onPick(p)
      }}
    >
      <SelectTrigger aria-label={label} className="w-full bg-background sm:w-72">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {group('Numbers', NUMBER_PRESETS)}
        <SelectSeparator />
        {group('Words', WORD_PRESETS)}
      </SelectContent>
    </Select>
  )
}

/** One attribute's scale: a ready-made one, numbers with their step, or words. */
function ScaleEditor({ own, scale, onChange, onReset, numericStart, canReset = true }: {
  /** The form's own scale for this attribute (an added one: its starting scale). */
  own: AttributeScaleType
  /** False for an attribute added at setup: it has no form scale to go back to. */
  canReset?: boolean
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
      <PresetSelect
        label="Ready-made scale"
        active={(p) => !!scale && sameScale(scale, p.scale)}
        onPick={(p) => set(p.scale)}
        placeholder={scale ? 'Own scale, set below' : `Form's scale, ${scaleSummary(own)}`}
      />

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
          {scale && canReset && (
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
  /** What the setup changes on the form: scales, attributes left out, attributes added. */
  value: FormChanges
  onChange: (v: FormChanges) => void
  disabled?: boolean
}

interface Row {
  attribute: string
  /** The form's own scale; null for an attribute added here. */
  own: AttributeScaleType | null
  /** The scale set here, if any. */
  set: ChosenScale | null
}

/**
 * The session's attributes and their scales. A ready-made scale for the whole
 * form in one click, then every attribute on its own line: open one to give
 * it a ready-made scale, its own numbers and step (whole points, halves or
 * quarters) or a list of words, or take the form's scale back. An attribute
 * can be left out (and put back), and new ones added with a scale of their
 * own. Yes / no attributes keep their scale.
 */
export function ScaleSetting({ attributes, value, onChange, disabled }: ScaleSettingProps) {
  const [openRow, setOpenRow] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  const byName = new Map(value.scales.map((c) => [c.attribute, c.scale] as const))
  const base = attributes ?? []
  const kept = base.filter((a) => !value.removed.includes(a.attribute))
  const rows: Row[] = [
    ...kept.map((a) => ({ attribute: a.attribute, own: a.scale, set: a.scale.type === 'boolean' ? null : byName.get(a.attribute) ?? null })),
    ...value.added.map((n) => ({ attribute: n, own: null, set: byName.get(n) ?? null })),
  ]
  const scored = rows.filter((r) => r.own?.type !== 'boolean')
  // What the whole-form presets look at: an added attribute counts by the scale it has
  const asForm = scored.map((r) => ({ attribute: r.attribute, scale: (r.own ?? r.set ?? NUMBER_PRESETS[0].scale) as AttributeScaleType }))
  const firstNumeric = asForm.find((a) => a.scale.type === 'numeric')
  const numericStart = (firstNumeric ? editable(firstNumeric.scale) : NUMBER_PRESETS[4].scale) as NumericScale

  const emit = (scales: Map<string, ChosenScale>, removed = value.removed, added = value.added) => {
    const order = [...base.filter((a) => !removed.includes(a.attribute)).map((a) => a.attribute), ...added]
    onChange({ scales: order.filter((n) => scales.has(n)).map((n) => ({ attribute: n, scale: scales.get(n)! })), removed, added })
  }
  const setOne = (attribute: string, scale: ChosenScale | null) => {
    const next = new Map(byName)
    if (scale) next.set(attribute, scale)
    else next.delete(attribute)
    emit(next)
  }
  const applyAll = (p: ScalePreset) => {
    const targets = new Set(presetTargets({ attributes: asForm }, p.scale.type))
    const next = new Map(byName)
    for (const a of asForm) if (targets.has(a.attribute)) next.set(a.attribute, p.scale)
    emit(next)
  }
  const allOn = (p: ScalePreset) => {
    const targets = presetTargets({ attributes: asForm }, p.scale.type)
    return targets.length > 0 && targets.every((n) => {
      const s = byName.get(n)
      return !!s && sameScale(s, p.scale)
    })
  }
  const resetAll = () => {
    const next = new Map([...byName].filter(([n]) => value.added.includes(n)))
    emit(next)
  }
  const remove = (r: Row) => {
    if (openRow === r.attribute) setOpenRow(null)
    if (r.own === null) {
      const next = new Map(byName)
      next.delete(r.attribute)
      emit(next, value.removed, value.added.filter((n) => n !== r.attribute))
    } else emit(byName, [...value.removed, r.attribute])
  }
  const putBack = (name: string) => emit(byName, value.removed.filter((n) => n !== name))
  const add = () => {
    const name = cleanAttributeName(newName)
    if (!name) return
    const taken = rows.find((r) => r.attribute.toLowerCase() === name.toLowerCase())
    if (taken) return setAddError(`${taken.attribute} is already on the list.`)
    const leftOut = value.removed.find((n) => n.toLowerCase() === name.toLowerCase())
    setNewName('')
    setAddError(null)
    if (leftOut) return putBack(leftOut)
    if (value.added.length >= MAX_ADDED) return setAddError(`Up to ${MAX_ADDED} attributes can be added.`)
    // A new attribute starts on the scale most of the form uses
    const common = scored.map((r) => r.set ?? (r.own ? editable(r.own) : null)).filter((x): x is ChosenScale => !!x)
    const start = common.find((x) => common.filter((y) => sameScale(x, y)).length * 2 > common.length) ?? common[0] ?? numericStart
    const next = new Map(byName)
    next.set(name, start)
    emit(next, value.removed, [...value.added, name])
    setOpenRow(name)
  }
  const wordsKept = scored.filter((r) => r.own?.type === 'wording').map((r) => r.attribute)
  const ownChanged = value.scales.some((c) => !value.added.includes(c.attribute))

  if (attributes === null) return <p className="text-xs text-muted-foreground">Loading the form…</p>

  return (
    <fieldset disabled={disabled} className={cn('space-y-3', disabled && 'opacity-70')}>
      <div className="space-y-2.5 rounded-lg border p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium">Ready-made, for the whole form</span>
          {ownChanged && (
            <Button type="button" variant="ghost" size="sm" className="-my-1 h-7 text-xs" onClick={resetAll}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />Form&apos;s own scales
            </Button>
          )}
        </div>
        <PresetSelect
          label="Ready-made scale for the whole form"
          active={allOn}
          onPick={applyAll}
          placeholder={ownChanged ? 'Mixed, set per attribute' : "The form's own scales"}
        />
        {wordsKept.length > 0 && (
          <p className="text-xs text-muted-foreground">Numbers leave {wordsKept.join(', ')} on {wordsKept.length === 1 ? 'its' : 'their'} words; words change every attribute.</p>
        )}
      </div>

      <ul className="divide-y rounded-lg border">
        {rows.map((r) => {
          const fixed = r.own?.type === 'boolean'
          const open = !fixed && openRow === r.attribute
          const problem = r.set ? scaleProblem(r.set) : null
          const shown = r.set ?? r.own
          return (
            <li key={r.attribute}>
              <div className="flex items-center">
                {fixed ? (
                  <div className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-sm text-muted-foreground">
                    <span className="min-w-0 flex-1 leading-tight">{r.attribute}</span>
                    <span className="shrink-0 text-xs">{shown ? scaleSummary(shown) : ''}</span>
                    <span className="w-4 shrink-0" aria-hidden />
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenRow(open ? null : r.attribute)}
                    className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/40"
                  >
                    <span className="min-w-0 flex-1 font-medium leading-tight">{r.attribute}</span>
                    {r.own === null && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">Added</span>}
                    {problem && <span className="text-[11px] text-destructive">Check the scale</span>}
                    <span className={cn('shrink-0 text-right text-xs tabular-nums', r.set ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                      {shown ? scaleSummary(shown) : ''}
                    </span>
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
                  </button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="mr-1 h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                  aria-label={r.own === null ? `Remove ${r.attribute}` : `Leave ${r.attribute} out`}
                  title={r.own === null ? 'Remove' : 'Leave out of this session'}
                  disabled={rows.length <= 1}
                  onClick={() => remove(r)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              {open && (
                <div className="border-t bg-muted/30 px-3 py-3">
                  <ScaleEditor
                    own={r.own ?? r.set ?? numericStart}
                    canReset={r.own !== null}
                    scale={r.set}
                    numericStart={numericStart}
                    onChange={(s) => setOne(r.attribute, s)}
                    onReset={() => setOne(r.attribute, null)}
                  />
                </div>
              )}
            </li>
          )
        })}
        <li className="space-y-1.5 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Input
              value={newName}
              maxLength={40}
              aria-label="New attribute"
              placeholder="Add an attribute, e.g. Sweetness or Body intensity"
              onChange={(e) => { setNewName(e.target.value); setAddError(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
              className="h-9"
            />
            <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" disabled={!newName.trim()} onClick={add}>
              <Plus className="mr-1.5 h-4 w-4" />Add
            </Button>
          </div>
          {addError && <p className="text-xs text-destructive">{addError}</p>}
          {value.removed.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-xs text-muted-foreground">Left out:</span>
              {value.removed.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => putBack(n)}
                  title="Put back"
                  className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Plus className="h-3 w-3" />{n}
                </button>
              ))}
            </div>
          )}
        </li>
      </ul>
    </fieldset>
  )
}
