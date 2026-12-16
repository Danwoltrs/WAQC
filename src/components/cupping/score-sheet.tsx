'use client'

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { scoreValues, snapScore, type AttributeScaleType } from '@/types/attribute-scales'
import { DECIMAL_TYPING, parseDecimal } from '@/lib/decimal-input'
import { useKeyboardInset } from '@/hooks/use-keyboard-inset'
import { cn } from '@/lib/utils'

export interface ScoreSheetItem {
  key: string
  label: string
  /** A short note under the name, e.g. the spec range. */
  hint?: string | null
  scale: AttributeScaleType
  value: number | null
}

export interface ScoreSheetText {
  done: string
  previous: string
  next: string
  yes: string
  no: string
  notScored: string
}

export interface ScoreSheetProps {
  items: ScoreSheetItem[]
  /** The attribute shown; null keeps the sheet closed. */
  index: number | null
  onIndexChange: (index: number | null) => void
  onChange: (key: string, value: number | null) => void
  /** A score as the reader writes it (a comma in Portuguese). */
  format: (n: number) => string
  text: ScoreSheetText
  /** A scale word in the reader's language. */
  word?: (label: string) => string
  /** Classes of the selected chip and the Done button. */
  accentClassName?: string
}

/** Pressing these must not take focus from the score box, so the phone keyboard stays up. */
const keepFocus = {
  onPointerDown: (e: SyntheticEvent) => e.preventDefault(),
  onMouseDown: (e: SyntheticEvent) => e.preventDefault(),
}

function nearestWord(scale: AttributeScaleType, v: number | null): string | null {
  if (scale.type !== 'wording' || v === null) return null
  return [...scale.options].sort((a, b) => Math.abs(a.value - v) - Math.abs(b.value - v))[0]?.label ?? null
}

const ROUND = 'grid shrink-0 place-items-center rounded-full border-[0.5px] border-border bg-background disabled:opacity-35'

/**
 * One attribute at a time, in a panel that slides up from the bottom: the
 * score typed in a large box (comma or dot) or stepped with − / +, the words
 * of a word scale as chips, yes / no as a pair, and arrows to the previous
 * and next attribute. The arrows keep the keyboard up, and the panel rides
 * above it, so a whole form can be typed through without closing anything.
 */
export function ScoreSheet({ items, index, onIndexChange, onChange, format, text, word = (s) => s, accentClassName = 'bg-[#556b2f] text-white' }: ScoreSheetProps) {
  const open = index !== null && index >= 0 && index < items.length
  // While the panel slides away it keeps showing the attribute it had
  const shownRef = useRef<number | null>(null)
  if (open) shownRef.current = index
  const shown = open ? index : shownRef.current
  const item = shown !== null ? items[shown] ?? null : null
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const inset = useKeyboardInset(open)

  const typing = () => typeof document !== 'undefined' && inputRef.current !== null && document.activeElement === inputRef.current
  // Select the box's text right after the next render, before another key
  // arrives, so the next digits replace the score shown
  const selectPending = useRef(false)
  const selectSoon = () => { selectPending.current = true }
  useLayoutEffect(() => {
    if (!selectPending.current) return
    selectPending.current = false
    inputRef.current?.select()
  })

  /** Put what is typed into the attribute: the nearest step, clamped to the scale. */
  const settle = () => {
    if (!item || draft === null) return
    const n = parseDecimal(draft)
    const next = draft.trim() === '' ? null : Number.isFinite(n) ? snapScore(item.scale, n) : item.value
    if (next !== item.value) onChange(item.key, next)
  }

  const go = (to: number | null) => {
    settle()
    if (to === null || to < 0 || to >= items.length) {
      setDraft(null)
      onIndexChange(null)
      return
    }
    const target = items[to]
    const keepTyping = typing() && target.scale.type !== 'boolean'
    onIndexChange(to)
    setDraft(keepTyping ? (target.value === null ? '' : format(target.value)) : null)
    if (keepTyping) selectSoon()
  }

  const set = (v: number | null) => {
    if (!item) return
    onChange(item.key, v)
    if (typing()) {
      setDraft(v === null ? '' : format(v))
      selectSoon()
    }
  }

  const last = shown !== null && shown === items.length - 1
  const onArrowKeys = (e: KeyboardEvent) => {
    if (index === null || e.target === inputRef.current) return
    if (e.key === 'ArrowLeft' && index > 0) go(index - 1)
    if (e.key === 'ArrowRight' && !last) go(index + 1)
  }

  let body: React.ReactNode = null
  if (item && item.scale.type === 'boolean') {
    const yes = item.scale.trueValue ?? 10
    const no = item.scale.falseValue ?? 0
    body = (
      <div className="mt-5 grid grid-cols-2 gap-2">
        {([[text.yes, yes], [text.no, no]] as const).map(([label, v]) => (
          <button
            key={label}
            type="button"
            aria-pressed={item.value === v}
            onClick={() => set(item.value === v ? null : v)}
            className={cn('h-14 rounded-2xl border-[0.5px] border-border text-[16px] font-medium', item.value === v ? cn('border-transparent', accentClassName) : 'bg-background')}
          >
            {label}
          </button>
        ))}
      </div>
    )
  } else if (item) {
    const scale = item.scale
    const values = scoreValues(scale)
    const lo = values[0]
    const hi = values[values.length - 1]
    const at = item.value === null ? -1 : values.findIndex((v) => Math.abs(v - (item.value as number)) < 0.001)
    const step = (dir: 1 | -1) => {
      if (at < 0) return set(values[Math.floor(values.length / 2)])
      set(values[Math.min(values.length - 1, Math.max(0, at + dir))])
    }
    const nearest = nearestWord(scale, item.value)
    body = (
      <>
        <div className="mt-4 flex items-center justify-center gap-3">
          <button type="button" {...keepFocus} onClick={() => step(-1)} disabled={at === 0} aria-label={`${item.label} −`} className={cn(ROUND, 'h-14 w-14')}>
            <Minus className="h-5 w-5" />
          </button>
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            enterKeyHint={last ? 'done' : 'next'}
            autoComplete="off"
            aria-label={item.label}
            placeholder="–"
            value={draft ?? (item.value === null ? '' : format(item.value))}
            onFocus={() => {
              setDraft(item.value === null ? '' : format(item.value))
              selectSoon()
            }}
            onChange={(e) => {
              const raw = e.target.value
              if (!DECIMAL_TYPING.test(raw)) return
              setDraft(raw)
              if (raw === '') return onChange(item.key, null)
              const n = parseDecimal(raw)
              if (Number.isFinite(n) && n >= lo && n <= hi) onChange(item.key, snapScore(scale, n))
            }}
            onBlur={() => {
              settle()
              setDraft(null)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              go(last || index === null ? null : index + 1)
            }}
            className="h-16 w-32 rounded-2xl border-[0.5px] border-border bg-background text-center text-[32px] font-semibold tabular-nums placeholder:text-muted-foreground focus:border-foreground/40 focus:outline-none focus:ring-2 focus:ring-foreground/10"
          />
          <button type="button" {...keepFocus} onClick={() => step(1)} disabled={at === values.length - 1} aria-label={`${item.label} +`} className={cn(ROUND, 'h-14 w-14')}>
            <Plus className="h-5 w-5" />
          </button>
        </div>
        <p className="mt-2 text-center text-[13px] text-muted-foreground tabular-nums">
          {scale.type === 'wording'
            ? item.value === null ? text.notScored : nearest ? word(nearest) : ''
            : `${format(lo)} – ${format(hi)}`}
        </p>
        {scale.type === 'wording' && (
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {[...scale.options].sort((a, b) => a.display_order - b.display_order).map((o) => (
              <button
                key={`${o.label}-${o.value}`}
                type="button"
                {...keepFocus}
                aria-pressed={item.value === o.value}
                onClick={() => set(item.value === o.value ? null : o.value)}
                className={cn('min-h-[40px] rounded-full border-[0.5px] border-border px-3 text-[13px]', item.value === o.value ? cn('border-transparent', accentClassName) : 'bg-background')}
              >
                {word(o.label)}
              </button>
            ))}
          </div>
        )}
      </>
    )
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!o) go(null) }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/25 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            inputRef.current?.focus({ preventScroll: true })
          }}
          onKeyDown={onArrowKeys}
          style={{ bottom: inset }}
          className={cn(
            'fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-lg rounded-t-[20px] border-t-[0.5px] border-border bg-background px-4 pt-2.5 shadow-[0_-8px_30px_rgba(0,0,0,0.12)] focus:outline-none',
            inset > 0 ? 'pb-3' : 'pb-[max(16px,env(safe-area-inset-bottom))]',
            'duration-300 data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom',
          )}
        >
          <div aria-hidden className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-muted-foreground/30" />
          {item && shown !== null && (
            <>
              <div className="flex items-center gap-2">
                <button type="button" {...keepFocus} onClick={() => go(shown - 1)} disabled={shown === 0} aria-label={text.previous} className={cn(ROUND, 'h-12 w-12 bg-muted')}>
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <div className="min-w-0 flex-1 text-center">
                  <DialogPrimitive.Title className="truncate text-[17px] font-semibold">{item.label}</DialogPrimitive.Title>
                  <DialogPrimitive.Description className="truncate text-[12px] text-muted-foreground tabular-nums">
                    {shown + 1} / {items.length}
                    {item.hint ? ` · ${item.hint}` : ''}
                  </DialogPrimitive.Description>
                </div>
                <button type="button" {...keepFocus} onClick={() => go(shown + 1)} disabled={last} aria-label={text.next} className={cn(ROUND, 'h-12 w-12 bg-muted')}>
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
              {body}
              <button type="button" onClick={() => go(null)} className={cn('mt-4 h-12 w-full rounded-full text-[15px] font-medium', accentClassName)}>
                {text.done}
              </button>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
