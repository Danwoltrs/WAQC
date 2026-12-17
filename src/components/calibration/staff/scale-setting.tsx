'use client'

import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { cleanMainScale, defaultFollowers, scaleSummary } from '@/lib/calibration/forms'
import { MAIN_SCALE_STEPS, type MainScale } from '@/lib/calibration/types'
import type { NumericScale, WordingScale } from '@/types/attribute-scales'
import type { AttributeWithScale } from '@/types/cupping-templates'
import { cn } from '@/lib/utils'

type Mode = 'form' | 'numeric' | 'wording'

const NUMERIC_START: NumericScale = { type: 'numeric', min: 1, max: 7, increment: 0.25, exact: true }
const WORDS_START = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent']
const RANGES: [number, number][] = [[1, 5], [1, 7], [0, 10], [6, 10]]

const words = (labels: string[]): WordingScale => ({
  type: 'wording',
  exact: true,
  options: labels.map((label, k) => ({ label, value: k + 1, display_order: k })),
})

/** Why a main scale cannot be saved yet, in a sentence; null when it can. */
export function mainScaleProblem(main: MainScale | null): string | null {
  if (!main) return null
  const s = main.scale
  if (s.type === 'numeric') {
    if (!(s.max > s.min)) return 'The top of the scale must be above the bottom.'
    if (s.min < 0 || s.max > 100) return 'Keep the scale between 0 and 100.'
    if (!cleanMainScale(main)) return `${s.min} to ${s.max} does not land on a step of ${s.increment}.`
  } else {
    const filled = s.options.filter((o) => o.label.trim())
    if (filled.length < 2) return 'A word scale needs at least two words.'
    if (new Set(filled.map((o) => o.label.trim().toLowerCase())).size !== filled.length) return 'Each word can be used once.'
  }
  if (main.attributes.length === 0) return 'Tick at least one attribute for the scale, or use the form’s own scales.'
  return null
}

/** A number box that lets the field be empty while typing. */
function NumberBox({ value, onChange, label, disabled }: { value: number; onChange: (n: number) => void; label: string; disabled?: boolean }) {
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
      disabled={disabled}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(n)
      }}
      className="h-9 w-20 text-center tabular-nums"
    />
  )
}

export interface ScaleSettingProps {
  /** The chosen form's attributes on their own scales; null while the forms load. */
  attributes: AttributeWithScale[] | null
  value: MainScale | null
  onChange: (v: MainScale | null) => void
  disabled?: boolean
}

/**
 * The session's attribute scale: the form's own scales, one numeric scale
 * (1 to 7 in quarter points), or one list of words, for every attribute
 * ticked below it.
 */
export function ScaleSetting({ attributes, value, onChange, disabled }: ScaleSettingProps) {
  const mode: Mode = value ? value.scale.type : 'form'
  // Remember the other kind's draft, so flipping back and forth loses nothing.
  const [numeric, setNumeric] = useState<NumericScale>(value?.scale.type === 'numeric' ? value.scale : NUMERIC_START)
  const [wording, setWording] = useState<WordingScale>(value?.scale.type === 'wording' ? value.scale : words(WORDS_START))
  const scored = (attributes ?? []).filter((a) => a.scale.type !== 'boolean')
  const fixed = (attributes ?? []).filter((a) => a.scale.type === 'boolean')
  const problem = mainScaleProblem(value)

  const setMode = (m: Mode) => {
    if (m === 'form') return onChange(null)
    const scale = m === 'numeric' ? numeric : wording
    onChange({ scale, attributes: defaultFollowers({ attributes: attributes ?? [] }, m) })
  }
  const setScale = (scale: NumericScale | WordingScale) => {
    if (scale.type === 'numeric') setNumeric(scale)
    else setWording(scale)
    onChange({ scale, attributes: value?.attributes ?? [] })
  }
  const toggle = (name: string, on: boolean) => {
    if (!value) return
    const next = on ? [...value.attributes, name] : value.attributes.filter((a) => a !== name)
    // Keep the form's order.
    onChange({ ...value, attributes: scored.map((a) => a.attribute).filter((a) => next.includes(a)) })
  }

  const num = value?.scale.type === 'numeric' ? value.scale : null
  const wordList = value?.scale.type === 'wording' ? [...value.scale.options].sort((a, b) => a.display_order - b.display_order).map((o) => o.label) : []

  return (
    <fieldset disabled={disabled} className="space-y-3">
      <Segmented<Mode>
        aria-label="Attribute scale"
        value={mode}
        onValueChange={(m) => !disabled && setMode(m)}
        options={[
          { value: 'form', label: 'As the form' },
          { value: 'numeric', label: 'Numbers' },
          { value: 'wording', label: 'Words' },
        ]}
      />

      {num && (
        <div className="space-y-2.5 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">From</span>
            <NumberBox label="Lowest score" value={num.min} disabled={disabled} onChange={(n) => setScale({ ...num, min: n })} />
            <span className="text-muted-foreground">to</span>
            <NumberBox label="Highest score" value={num.max} disabled={disabled} onChange={(n) => setScale({ ...num, max: n })} />
            <span className="ml-2 text-muted-foreground">in steps of</span>
            <Segmented<string>
              aria-label="Step"
              size="sm"
              value={String(num.increment)}
              onValueChange={(s) => !disabled && setScale({ ...num, increment: Number(s) })}
              options={MAIN_SCALE_STEPS.map((s) => ({ value: String(s), label: String(s) }))}
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {RANGES.map(([lo, hi]) => (
              <button
                key={`${lo}-${hi}`}
                type="button"
                onClick={() => setScale({ ...num, min: lo, max: hi })}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs tabular-nums transition-colors',
                  num.min === lo && num.max === hi ? 'border-foreground bg-muted font-medium' : 'text-muted-foreground hover:bg-muted/50',
                )}
              >
                {lo}–{hi}
              </button>
            ))}
          </div>
        </div>
      )}

      {value?.scale.type === 'wording' && (
        <div className="space-y-2 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">Lowest first. Cuppers pick a word; the average is worked out on 1 to {wordList.length}.</p>
          <ol className="grid gap-1.5 sm:grid-cols-2">
            {wordList.map((w, k) => (
              <li key={k} className="flex items-center gap-1.5">
                <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{k + 1}</span>
                <Input
                  value={w}
                  maxLength={40}
                  aria-label={`Word ${k + 1}`}
                  onChange={(e) => setScale(words(wordList.map((x, j) => (j === k ? e.target.value : x))))}
                  className="h-9"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  aria-label={`Remove ${w || `word ${k + 1}`}`}
                  disabled={wordList.length <= 2}
                  onClick={() => setScale(words(wordList.filter((_, j) => j !== k)))}
                >
                  <X className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ol>
          {wordList.length < 10 && (
            <Button type="button" variant="outline" size="sm" onClick={() => setScale(words([...wordList, '']))}>
              <Plus className="mr-1.5 h-4 w-4" />Add a word
            </Button>
          )}
        </div>
      )}

      {attributes === null ? (
        <p className="text-xs text-muted-foreground">Loading the form…</p>
      ) : (
        <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {scored.map((a) => {
            const on = !!value?.attributes.includes(a.attribute)
            return (
              <li key={a.attribute} className="flex min-w-0 items-center gap-2 py-0.5 text-sm">
                {value && (
                  <Checkbox
                    id={`scale-${a.attribute}`}
                    checked={on}
                    onCheckedChange={(c) => toggle(a.attribute, c === true)}
                    aria-label={`${a.attribute} follows the scale`}
                  />
                )}
                <label htmlFor={value ? `scale-${a.attribute}` : undefined} className="min-w-0 font-medium leading-tight">{a.attribute}</label>
                <span className="ml-auto shrink-0 pl-2 text-right text-xs tabular-nums text-muted-foreground">{on && value ? scaleSummary(value.scale) : scaleSummary(a.scale)}</span>
              </li>
            )
          })}
          {fixed.map((a) => (
            <li key={a.attribute} className="flex min-w-0 items-center gap-2 py-0.5 text-sm text-muted-foreground">
              {value && <span className="w-4 shrink-0" aria-hidden />}
              <span className="min-w-0 leading-tight">{a.attribute}</span>
              <span className="ml-auto shrink-0 pl-2 text-xs">{scaleSummary(a.scale)}</span>
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="text-xs text-destructive">{problem}</p>}
    </fieldset>
  )
}
