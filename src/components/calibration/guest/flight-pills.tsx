'use client'

import { Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'

/**
 * The flights a guest can open: the one on the table marked with a dot,
 * the earlier ones still theirs to change unless locked.
 */
export function FlightPills({ flights, onTable, locked = [], value, onSelect, className }: {
  flights: number[]
  onTable: number
  locked?: number[]
  value: number
  onSelect: (flight: number) => void
  className?: string
}) {
  const i = useI18n()
  return (
    <div role="tablist" aria-label={i.t('flights')} className={cn('flex gap-1.5 overflow-x-auto [scrollbar-width:none]', className)}>
      {flights.map((f) => (
        <button
          key={f}
          type="button"
          role="tab"
          aria-selected={f === value}
          onClick={() => onSelect(f)}
          className={cn(
            'flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors coarse:h-9',
            f === value ? 'bg-foreground text-background' : 'bg-muted text-foreground hover:bg-muted/70',
          )}
        >
          {i.t('flight_n', { n: f })}
          {locked.includes(f) && (
            <>
              <Lock className="h-3 w-3 opacity-70" aria-hidden />
              <span className="sr-only">{i.t('locked')}</span>
            </>
          )}
          {f === onTable && (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-[#7a9a3f]" aria-hidden />
              <span className="sr-only">{i.t('flight_now')}</span>
            </>
          )}
        </button>
      ))}
    </div>
  )
}
