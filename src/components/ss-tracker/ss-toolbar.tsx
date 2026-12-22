'use client'

import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TRACKER_TABS, type TrackerTab } from '@/lib/ss-tracker/view'
import type { LabOption } from './use-readable-labs'

const ALL = 'all'
const ALL_LABS = '__all_labs'

export interface SsToolbarProps {
  tab: TrackerTab
  onTabChange: (tab: TrackerTab) => void
  counts: Record<TrackerTab, number>
  /** A clientKeyOf value, or 'all'. */
  client: string
  onClientChange: (client: string) => void
  clients: { value: string; label: string }[]
  /** The lab the rows are of; null = every lab (a user with no laboratory of their own). */
  lab: string | null
  onLabChange: (labId: string | null) => void
  /** Empty: no Lab filter (the user reads their own lab only). */
  labs: LabOption[]
  /** Offer "All labs" (the default view of a user with no laboratory). */
  allLabsOption: boolean
  search: string
  onSearchChange: (search: string) => void
}

/** The row under the title: the tabs with their counts, then Client, Lab and the search. */
export function SsToolbar({
  tab, onTabChange, counts, client, onClientChange, clients, lab, onLabChange, labs, allLabsOption, search, onSearchChange,
}: SsToolbarProps) {
  return (
    <>
      <Segmented
        size="sm"
        aria-label="Show"
        value={tab}
        onValueChange={onTabChange}
        options={TRACKER_TABS.map(t => ({ ...t, count: counts[t.value] }))}
      />
      <div className="ml-auto flex items-center gap-2">
        <Select value={client} onValueChange={onClientChange}>
          <SelectTrigger size="sm" aria-label="Client" className="w-auto min-w-[7.5rem] max-w-[12rem] gap-1.5">
            <span className="text-muted-foreground">Client:</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All</SelectItem>
            {clients.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
          </SelectContent>
        </Select>
        {labs.length > 0 && (
          <Select value={lab ?? ALL_LABS} onValueChange={v => onLabChange(v === ALL_LABS ? null : v)}>
            <SelectTrigger size="sm" aria-label="Lab" className="w-auto min-w-[7.5rem] max-w-[12rem] gap-1.5">
              <span className="text-muted-foreground">Lab:</span>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {allLabsOption && <SelectItem value={ALL_LABS}>All labs</SelectItem>}
              {labs.map(l => <SelectItem key={l.id} value={l.id}>{l.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <div className="relative w-[200px]">
          <Search aria-hidden className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            inputSize="sm"
            type="search"
            aria-label="Search"
            placeholder="Contract, ref, shipper"
            value={search}
            onChange={e => onSearchChange(e.target.value)}
            className="pl-8"
          />
        </div>
      </div>
    </>
  )
}
