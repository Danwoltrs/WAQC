'use client'

import { Fragment, useState } from 'react'
import { ChevronUp, Minus, Plus } from 'lucide-react'
import type { AttributeScaleType } from '@/types/attribute-scales'
import type { AttributeWithScale } from '@/types/cupping-templates'
import { scaleValues, snapScore } from '@/lib/calibration/forms'
import { scaleWord } from '@/lib/calibration/attributes'
import { DECIMAL_TYPING, parseDecimal } from '@/lib/decimal-input'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'

export interface AttributeInputProps {
  attribute: AttributeWithScale
  value: number | null
  onChange: (v: number | null) => void
  disabled?: boolean
  /** Tapping the name opens the attribute in the score sheet. */
  onOpen?: () => void
}

/**
 * The score typed in, comma or dot: a phone keypad in Brazil or Europe only
 * offers a comma. Lands on the nearest quarter point of the scale as it is
 * typed and settles there when the box is left.
 */
function ScoreBox({ scale, value, onChange, label, disabled, compact }: { scale: AttributeScaleType; value: number | null; onChange: (v: number | null) => void; label: string; disabled?: boolean; compact?: boolean }) {
  const i = useI18n()
  const [text, setText] = useState<string | null>(null)
  const values = scaleValues(scale)
  const lo = values[0]
  const hi = values[values.length - 1]
  return (
    <input
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={label}
      disabled={disabled}
      placeholder="–"
      value={text ?? (value === null ? '' : i.num(value))}
      onFocus={(e) => {
        setText(value === null ? '' : i.num(value))
        const el = e.currentTarget
        requestAnimationFrame(() => el.select())
      }}
      onChange={(e) => {
        const raw = e.target.value
        if (!DECIMAL_TYPING.test(raw)) return
        setText(raw)
        if (raw === '') return onChange(null)
        const n = parseDecimal(raw)
        if (Number.isFinite(n) && n >= lo && n <= hi) onChange(snapScore(scale, n))
      }}
      onBlur={() => {
        if (text === null) return
        const n = parseDecimal(text)
        setText(null)
        const next = text.trim() === '' ? null : Number.isFinite(n) ? snapScore(scale, n) : value
        if (next !== value) onChange(next)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        // On a keyboard, the arrows step through the scale.
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          const idx = value === null ? -1 : values.findIndex((v) => Math.abs(v - value) < 0.001)
          const next = idx < 0 ? values[Math.floor(values.length / 2)] : values[Math.min(values.length - 1, Math.max(0, idx + (e.key === 'ArrowUp' ? 1 : -1)))]
          setText(null)
          onChange(next)
        }
      }}
      className={cn(
        'h-10 w-[4.5rem] shrink-0 rounded-xl border-[0.5px] border-border bg-background px-2 text-center text-[18px] font-semibold tabular-nums',
        compact && 'h-9 w-16 rounded-lg text-[16px]',
        'placeholder:text-muted-foreground focus:border-[#556b2f] focus:outline-none focus:ring-2 focus:ring-[#556b2f]/25 disabled:opacity-60',
      )}
    />
  )
}

/** "Fragrance/Aroma" may wrap after the slash on a narrow phone. */
function breakAtSlash(text: string) {
  const parts = text.split('/')
  return parts.map((part, k) => (
    <Fragment key={k}>
      {part}
      {k < parts.length - 1 && <>/<wbr /></>}
    </Fragment>
  ))
}

const STEP_BTN = 'grid h-10 w-10 shrink-0 place-items-center rounded-full border-[0.5px] border-border bg-background disabled:opacity-40'

/**
 * One attribute of the form, sized for a thumb. Every scored attribute takes
 * quarter points, typed in a box or stepped with − / +: a numeric scale adds
 * a slider, a word scale keeps its words as chips for a quick pick. Yes / no
 * is a pair. Tapping the name opens the score sheet (`onOpen`), the second
 * way in. Nothing is pre-filled: an untouched attribute stays unscored.
 */
export function AttributeInput({ attribute, value, onChange, disabled, onOpen }: AttributeInputProps) {
  const i = useI18n()
  const { scale } = attribute
  const label = i.form(attribute.attribute)
  const name = onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={i.t('score_attribute', { name: label })}
      className="-my-2 inline-flex min-h-[40px] min-w-0 items-center gap-1 py-2 text-left text-[14px] font-semibold leading-tight"
    >
      <span className="min-w-0">{breakAtSlash(label)}</span>
      <ChevronUp aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
    </button>
  ) : (
    <span className="min-w-0 text-[14px] font-semibold">{breakAtSlash(label)}</span>
  )

  if (scale.type === 'wording') {
    const options = [...scale.options].sort((a, b) => a.display_order - b.display_order)
    const values = scaleValues(scale)
    const idx = value === null ? -1 : values.findIndex((v) => Math.abs(v - value) < 0.001)
    const word = scaleWord(scale, value)
    const step = (dir: 1 | -1) => {
      if (idx < 0) return onChange(values[Math.floor(values.length / 2)])
      onChange(values[Math.min(values.length - 1, Math.max(0, idx + dir))])
    }
    return (
      <fieldset className="space-y-1.5" disabled={disabled}>
        <legend className="sr-only">{label}</legend>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div>{name}</div>
            <div className="truncate text-[12px] leading-tight text-muted-foreground">{value === null ? i.t('not_scored') : word ? i.form(word) : ''}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" disabled={disabled || idx === 0} onClick={() => step(-1)} aria-label={`${label} −`} className={STEP_BTN}>
              <Minus className="h-4 w-4" />
            </button>
            <ScoreBox scale={scale} value={value} onChange={onChange} label={label} disabled={disabled} />
            <button type="button" disabled={disabled || idx === values.length - 1} onClick={() => step(1)} aria-label={`${label} +`} className={STEP_BTN}>
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {options.map((o) => (
            <button
              key={`${o.label}-${o.value}`}
              type="button"
              aria-pressed={value === o.value}
              onClick={() => onChange(value === o.value ? null : o.value)}
              className={cn(
                'min-h-[34px] rounded-full border-[0.5px] border-border px-2.5 text-[12.5px] transition-colors',
                value === o.value ? 'border-transparent bg-[#556b2f] text-white' : 'bg-background hover:bg-muted',
              )}
            >
              {i.form(o.label)}
            </button>
          ))}
        </div>
      </fieldset>
    )
  }

  if (scale.type === 'boolean') {
    const yes = scale.trueValue ?? 10
    const no = scale.falseValue ?? 0
    return (
      <div className="flex items-center justify-between gap-3">
        {name}
        <div className="inline-flex rounded-full bg-muted p-1" role="group" aria-label={label}>
          {([[i.t('yes'), yes], [i.t('no'), no]] as const).map(([text, v]) => (
            <button
              key={text}
              type="button"
              disabled={disabled}
              aria-pressed={value === v}
              onClick={() => onChange(value === v ? null : v)}
              className={cn('min-h-[36px] min-w-[64px] rounded-full px-4 text-[13px] font-medium', value === v ? 'bg-background shadow-sm' : 'text-muted-foreground')}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const values = scaleValues(scale)
  const idx = value === null ? -1 : values.findIndex((v) => Math.abs(v - value) < 0.001)
  const mid = values[Math.floor(values.length / 2)]
  const step = (dir: 1 | -1) => {
    if (idx < 0) return onChange(mid)
    const next = values[Math.min(values.length - 1, Math.max(0, idx + dir))]
    onChange(next)
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        {name}
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" disabled={disabled || idx === 0} onClick={() => step(-1)} aria-label={`${label} −`} className={STEP_BTN}>
            <Minus className="h-4 w-4" />
          </button>
          <ScoreBox scale={scale} value={value} onChange={onChange} label={label} disabled={disabled} />
          <button type="button" disabled={disabled || idx === values.length - 1} onClick={() => step(1)} aria-label={`${label} +`} className={STEP_BTN}>
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span aria-hidden className="w-4 shrink-0 text-[11px] text-muted-foreground tabular-nums">{i.num(values[0])}</span>
        <input
          type="range"
          aria-label={label}
          disabled={disabled}
          min={0}
          max={values.length - 1}
          step={1}
          value={idx < 0 ? Math.floor(values.length / 2) : idx}
          onChange={(e) => onChange(values[Number(e.target.value)])}
          onPointerDown={() => { if (idx < 0) onChange(mid) }}
          className={cn('calibration-range h-8 min-w-0 flex-1 cursor-pointer', idx < 0 && 'is-empty')}
        />
        <span aria-hidden className="w-4 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">{i.num(values[values.length - 1])}</span>
      </div>
    </div>
  )
}

const ROW_BTN = 'grid h-9 w-9 shrink-0 place-items-center rounded-full border-[0.5px] border-border bg-background hover:bg-muted disabled:opacity-40'

/**
 * One attribute as a row of the desktop table, the way the lab's own cupping
 * screen lays it out: the name (click it for the score panel), the scale's
 * range, then the score box with − / + (the arrow keys step too) and, on a
 * word scale, its words in a list in a column of their own. Yes / no is a pair.
 */
export function AttributeRow({ attribute, value, onChange, disabled, onOpen, wordColumn }: AttributeInputProps & {
  /** Some attribute of the form is on words: the table has a column for them. */
  wordColumn?: boolean
}) {
  const i = useI18n()
  const { scale } = attribute
  const label = i.form(attribute.attribute)
  const values = scaleValues(scale)
  const idx = value === null ? -1 : values.findIndex((v) => Math.abs(v - value) < 0.001)
  const step = (dir: 1 | -1) => {
    if (idx < 0) return onChange(values[Math.floor(values.length / 2)])
    onChange(values[Math.min(values.length - 1, Math.max(0, idx + dir))])
  }
  const name = onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={i.t('score_attribute', { name: label })}
      className="min-w-0 text-left text-[14px] font-medium underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 hover:decoration-foreground"
    >
      {label}
    </button>
  ) : (
    <span className="min-w-0 text-[14px] font-medium">{label}</span>
  )
  const range = scale.type === 'numeric' ? `${i.num(values[0])}–${i.num(values[values.length - 1])}` : ''

  let control: React.ReactNode
  let words: React.ReactNode = null
  if (scale.type === 'boolean') {
    const yes = scale.trueValue ?? 10
    const no = scale.falseValue ?? 0
    control = (
      <div className="inline-flex rounded-full bg-muted p-1" role="group" aria-label={label}>
        {([[i.t('yes'), yes], [i.t('no'), no]] as const).map(([text, v]) => (
          <button
            key={text}
            type="button"
            disabled={disabled}
            aria-pressed={value === v}
            onClick={() => onChange(value === v ? null : v)}
            className={cn('min-h-[30px] min-w-[56px] rounded-full px-3 text-[13px] font-medium', value === v ? 'bg-background shadow-sm' : 'text-muted-foreground')}
          >
            {text}
          </button>
        ))}
      </div>
    )
  } else {
    control = (
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={disabled || idx === 0} onClick={() => step(-1)} aria-label={`${label} −`} className={ROW_BTN}>
          <Minus className="h-3.5 w-3.5" />
        </button>
        <ScoreBox scale={scale} value={value} onChange={onChange} label={label} disabled={disabled} compact />
        <button type="button" disabled={disabled || idx === values.length - 1} onClick={() => step(1)} aria-label={`${label} +`} className={ROW_BTN}>
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    )
    if (scale.type === 'wording') {
      const options = [...scale.options].sort((a, b) => a.value - b.value)
      const word = scaleWord(scale, value)
      words = (
        <select
          aria-label={label}
          disabled={disabled}
          value={value !== null && options.some((o) => o.value === value) ? String(value) : ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
          className="h-9 w-40 rounded-lg border-[0.5px] border-border bg-background px-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-[#556b2f]/25"
        >
          <option value="">{value !== null && word ? `≈ ${i.form(word)}` : '–'}</option>
          {options.map((o) => (
            <option key={`${o.label}-${o.value}`} value={String(o.value)}>{i.form(o.label)}</option>
          ))}
        </select>
      )
    }
  }

  // Cells of the table's grid (see AttributeTable), so the boxes line up under each other
  const cell = 'flex min-h-[48px] items-center border-b-[0.5px] border-border py-1.5'
  return (
    <>
      <div className={cn(cell, 'gap-2 pr-6')}>
        {name}
        {range && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{range}</span>}
      </div>
      <div className={cell}>{control}</div>
      {wordColumn && <div className={cn(cell, 'pl-3')}>{words}</div>}
    </>
  )
}
