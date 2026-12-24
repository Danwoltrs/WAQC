'use client'

import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatDayMonthYear, parseTypedDate } from '@/lib/ss-tracker/dates'
import type { StuffingFact } from '@/lib/ss-tracker/types'

export interface StuffingInput { date: string; time: string | null; place: string | null }

export interface SsStuffingFormProps {
  /** The confirmed fact being edited; null for a first date. */
  initial: StuffingFact | null
  /** Brazil's date, 'YYYY-MM-DD': the year a typed dd/mm falls in. */
  today: string
  /** A save is under way: nothing can be sent twice. */
  pending: boolean
  onSave: (input: StuffingInput) => void
  onCancel: () => void
}

const FIELD = 'flex flex-col gap-1 text-[11px] text-muted-foreground'
const INPUT = 'h-8 text-[12.5px] md:text-[12.5px] text-foreground'

/**
 * The stuffing date typed by hand (spec §6, Part 1): the date (required, dd/mm or dd/mm/yyyy), the time
 * and the place. The full date it will be saved as shows under the field, so a dd/mm that falls in next
 * year is seen before it is saved.
 */
export function SsStuffingForm({ initial, today, pending, onSave, onCancel }: SsStuffingFormProps) {
  const [dateText, setDateText] = useState(() => formatDayMonthYear(initial?.date ?? null))
  const [time, setTime] = useState(initial?.time ?? '')
  const [place, setPlace] = useState(initial?.place ?? '')
  const [tried, setTried] = useState(false)
  const id = useId()

  const date = parseTypedDate(dateText, today)
  const dateError = tried && !date ? 'Type the date as dd/mm or dd/mm/yyyy.' : null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (!date || pending) return
    onSave({ date, time: time.trim() || null, place: place.trim() || null })
  }

  return (
    <form onSubmit={submit} noValidate aria-label="Stuffing date" className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <div className={FIELD}>
          <label htmlFor={`${id}-date`}>Date</label>
          <Input
            id={`${id}-date`}
            autoFocus
            inputSize="sm"
            className={INPUT}
            placeholder="dd/mm"
            value={dateText}
            onChange={(e) => setDateText(e.target.value)}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={`${id}-note`}
          />
          {/* The day it will be saved as, so a dd/mm that falls in next year is seen first. */}
          <span id={`${id}-note`} className={dateError ? 'text-red-600 dark:text-red-400' : undefined}>
            {dateError ?? (date ? formatDayMonthYear(date) : '\u00a0')}
          </span>
        </div>
        <label className={FIELD}>
          Time
          <Input inputSize="sm" className={INPUT} placeholder="hh:mm" maxLength={20} value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
      </div>
      <label className={FIELD}>
        Place
        <Input inputSize="sm" className={INPUT} maxLength={200} value={place} onChange={(e) => setPlace(e.target.value)} />
      </label>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>Save</Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
    </form>
  )
}
