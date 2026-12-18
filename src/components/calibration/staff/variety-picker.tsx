'use client'

import { useState } from 'react'
import { Check, ChevronsUpDown, Plus, X } from 'lucide-react'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { substringFilter } from '@/components/ui/searchable-select-filter'
import { VARIETIES, joinVarieties, splitVarieties } from '@/lib/calibration/varieties'
import { cn } from '@/lib/utils'

/**
 * A lot's varieties: pick as many as the lot holds from the list, or type one
 * that is not on it. Kept as the comma-separated `variety` text.
 */
export function VarietyPicker({
  id, value, onChange, className,
}: { id?: string; value: string | null; onChange: (v: string | null) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const chosen = splitVarieties(value)
  const has = (v: string) => chosen.some((c) => c.toLowerCase() === v.toLowerCase())
  const toggle = (v: string) => onChange(joinVarieties(has(v) ? chosen.filter((c) => c.toLowerCase() !== v.toLowerCase()) : [...chosen, v]))
  const typed = query.trim()
  const offerTyped = typed.length > 1 && !has(typed) && !VARIETIES.some((v) => v.toLowerCase() === typed.toLowerCase())
  // what the lot has that is not on the list stays pickable (and removable) here
  const options = [...VARIETIES, ...chosen.filter((c) => !VARIETIES.some((v) => v.toLowerCase() === c.toLowerCase()))]

  return (
    // `modal` so the list scrolls inside the lot dialog (see SearchableSelect)
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery('') }} modal>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          className={cn(
            'flex min-h-9 w-full items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1 text-left text-sm shadow-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            className,
          )}
        >
          <span className="flex min-w-0 flex-1 flex-wrap gap-1">
            {chosen.length === 0 && <span className="px-1 text-muted-foreground">Pick from the list or type one</span>}
            {chosen.map((v) => (
              <span key={v} className="inline-flex items-center gap-0.5 rounded-full bg-muted py-0.5 pl-2 pr-1 text-[12.5px]">
                {v}
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={`Remove ${v}`}
                  className="grid h-4 w-4 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
                  onPointerDown={(e) => {
                    // remove without opening the list
                    e.preventDefault()
                    e.stopPropagation()
                    toggle(v)
                  }}
                >
                  <X className="h-3 w-3" />
                </span>
              </span>
            ))}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command filter={substringFilter}>
          <CommandInput
            placeholder="Search or type a variety…"
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            <CommandEmpty>No varieties found</CommandEmpty>
            <CommandGroup>
              {options.map((v) => (
                <CommandItem key={v} value={v} onSelect={() => toggle(v)}>
                  <Check className={cn('mr-2 h-4 w-4', has(v) ? 'opacity-100' : 'opacity-0')} />
                  {v}
                </CommandItem>
              ))}
            </CommandGroup>
            {/* last, so Enter takes a match from the list first; alone when nothing matches */}
            {offerTyped && (
              <CommandGroup>
                <CommandItem value={`add ${typed}`} onSelect={() => { toggle(typed); setQuery('') }}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add “{typed}”
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
