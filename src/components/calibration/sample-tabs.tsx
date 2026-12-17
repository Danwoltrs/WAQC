'use client'

import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface SampleTab {
  id: string
  /** The lot number, or a word for a tab that is not one lot ("All"). */
  number?: number
  name?: string | null
  /** Ticked once the cupper has scored the lot. */
  done?: boolean
  doneLabel?: string
  children?: ReactNode
}

/**
 * The lots as a row of tabs under a hairline, the one in view tinted and
 * underlined in the house olive, as on the lab's own cupping screens. Scrolls sideways when the lots outgrow
 * the phone; `idPrefix` gives each tab an id to scroll it into view. With
 * `fill` the tabs share the width evenly, down to a thumb's width each.
 */
export function SampleTabs({ tabs, active, onSelect, label, idPrefix, className, innerClassName, fill }: {
  tabs: SampleTab[]
  active: string
  onSelect: (id: string) => void
  label: string
  idPrefix?: string
  className?: string
  innerClassName?: string
  fill?: boolean
}) {
  return (
    <nav aria-label={label} className={cn('sample-tabs-scroll overflow-x-auto border-b-[0.5px] border-border', className)}>
      <div role="tablist" className={cn('flex', innerClassName)}>
        {tabs.map((tab) => {
          const on = tab.id === active
          return (
            <button
              key={tab.id}
              id={idPrefix ? `${idPrefix}${tab.id}` : undefined}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onSelect(tab.id)}
              className={cn(
                'relative flex h-11 max-w-[200px] shrink-0 items-center gap-1.5 rounded-t-[10px] px-3 text-[13px] transition-colors',
                fill && 'min-w-[44px] max-w-none flex-1 justify-center',
                on ? 'bg-[var(--cal-ref-soft)] text-[#333333] dark:text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.number !== undefined && <span className={cn('tabular-nums', on ? 'font-bold' : 'font-semibold')}>{tab.number}</span>}
              {tab.name && <span className={cn('truncate', on && 'font-medium')}>{tab.name}</span>}
              {tab.children}
              {tab.done && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--cal-ref)]" aria-label={tab.doneLabel} />}
              <span
                aria-hidden
                className={cn('absolute inset-x-0 bottom-0 h-[3px] rounded-t-full transition-colors', on ? 'bg-[var(--cal-bar)]' : 'bg-transparent')}
              />
            </button>
          )
        })}
      </div>
    </nav>
  )
}
