'use client'

/**
 * One company search for the Reports page: QC clients, importers and roasters.
 * Each row shows the company name, its role chips and the certificate counts
 * for the last 3 / 6 / 12 months.
 *
 * cmdk trap: CommandItem value is the label (searchable); selection uses the id captured in the closure, never the value
 * string, so two companies sharing a label still resolve correctly.
 */

import * as React from 'react'
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ReportCompanyOption } from '@/lib/reports/report-companies'

interface CompanyReportPickerProps {
  options: ReportCompanyOption[]
  value: string
  onValueChange: (id: string) => void
  loading?: boolean
}

export function CompanyReportPicker({ options, value, onValueChange, loading }: CompanyReportPickerProps) {
  const [open, setOpen] = React.useState(false)
  const sorted = React.useMemo(
    () => [...options].sort((a, b) => b.certs12m - a.certs12m || a.label.localeCompare(b.label)),
    [options],
  )
  const selected = options.find((o) => o.id === value)

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={loading}
          className={cn('w-full justify-between font-normal', !selected && 'text-muted-foreground')}
        >
          <span className="truncate">{selected?.label || 'Select a company'}</span>
          {loading ? (
            <Loader2 className="ml-2 h-4 w-4 shrink-0 animate-spin opacity-50" />
          ) : (
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[420px] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search companies…" />
          <CommandList>
            <CommandEmpty>No companies found</CommandEmpty>
            <CommandGroup>
              {sorted.map((option) => (
                <CommandItem
                  key={option.id}
                  value={option.label}
                  onSelect={() => {
                    onValueChange(option.id)
                    setOpen(false)
                  }}
                >
                  <Check
                    className={cn('mr-2 h-4 w-4 shrink-0', value === option.id ? 'opacity-100' : 'opacity-0')}
                  />
                  <span className="truncate">{option.label}</span>
                  <span className="ml-2 flex shrink-0 gap-1">
                    {option.roles.map((role) => (
                      <span
                        key={role}
                        className="rounded-[4px] border border-border px-1.5 py-0.5 text-xs text-muted-foreground"
                      >
                        {role}
                      </span>
                    ))}
                  </span>
                  <span className="ml-auto flex shrink-0 gap-3 pl-3 text-xs tabular-nums text-muted-foreground">
                    <span>{option.certs3m} · 3 mo</span>
                    <span>{option.certs6m} · 6 mo</span>
                    <span>{option.certs12m} · 12 mo</span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
