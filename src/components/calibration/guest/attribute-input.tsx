'use client'

import { Minus, Plus } from 'lucide-react'
import type { AttributeWithScale } from '@/types/cupping-templates'
import { scaleValues } from '@/lib/calibration/forms'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'

export interface AttributeInputProps {
  attribute: AttributeWithScale
  value: number | null
  onChange: (v: number | null) => void
  disabled?: boolean
}

/**
 * One attribute of the form, sized for a thumb: a numeric scale is a slider
 * with 44 px − / + steps; a word scale is a row of chips; yes / no is a pair.
 * Nothing is pre-filled: an untouched attribute stays unscored.
 */
export function AttributeInput({ attribute, value, onChange, disabled }: AttributeInputProps) {
  const i = useI18n()
  const { scale } = attribute
  const label = i.form(attribute.attribute)

  if (scale.type === 'wording') {
    const options = [...scale.options].sort((a, b) => a.display_order - b.display_order)
    return (
      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="flex w-full items-baseline justify-between text-[14px] font-semibold">
          <span>{label}</span>
          <span className="text-[12px] font-normal text-muted-foreground">{value === null ? i.t('not_scored') : i.form(options.find((o) => o.value === value)?.label ?? '')}</span>
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {options.map((o) => (
            <button
              key={`${o.label}-${o.value}`}
              type="button"
              aria-pressed={value === o.value}
              onClick={() => onChange(value === o.value ? null : o.value)}
              className={cn(
                'min-h-[40px] rounded-full border-[0.5px] border-border px-3 text-[13px] transition-colors',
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
        <span className="text-[14px] font-semibold">{label}</span>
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
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[14px] font-semibold">{label}</span>
        <span className={cn('text-[20px] font-semibold tabular-nums', value === null && 'text-muted-foreground')}>
          {value === null ? '–' : i.num(value)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" disabled={disabled || idx === 0} onClick={() => step(-1)} aria-label={`${label} −`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-[0.5px] border-border bg-background disabled:opacity-40">
          <Minus className="h-4 w-4" />
        </button>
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
          className={cn('calibration-range h-11 w-full cursor-pointer', idx < 0 && 'is-empty')}
        />
        <button type="button" disabled={disabled || idx === values.length - 1} onClick={() => step(1)} aria-label={`${label} +`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-[0.5px] border-border bg-background disabled:opacity-40">
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="flex justify-between px-[52px] text-[11px] text-muted-foreground tabular-nums">
        <span>{i.num(values[0])}</span>
        <span>{i.num(values[values.length - 1])}</span>
      </div>
    </div>
  )
}
