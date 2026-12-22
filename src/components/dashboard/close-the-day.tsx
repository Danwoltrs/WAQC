'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { certOpenHref } from '@/components/command-palette/selection'
import { Button } from '@/components/ui/button'
import type { Block, TodayData } from '@/lib/dashboard/today'
import { cn } from '@/lib/utils'
import { daysText, PANEL, waitText } from './parts'

const ROW = 'flex w-full items-center gap-2.5 border-b px-3.5 py-2 text-left text-[13px] last:border-b-0'
const CLICK = 'hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

interface Item {
  title: string
  count: number
  note: string
  /** Colours the number. */
  days?: number
  href?: string
  /** Several things behind one line: the line opens them instead of a page. */
  children?: Array<{ href: string; text: string }>
}

function Line({ item, linked }: { item: Item; linked: boolean }) {
  const [open, setOpen] = useState(false)
  const icon = 'h-3.5 w-3.5 shrink-0 text-muted-foreground'
  const text = (
    <>
      <span className={cn('min-w-5 text-right font-semibold tabular-nums', item.days ? waitText(item.days) : '', !(item.days && item.days >= 3) && 'text-foreground')}>{item.count}</span>
      <span className="min-w-0 flex-1">
        {item.title}
        <span className="block truncate text-xs text-muted-foreground" title={item.note}>{item.note}</span>
      </span>
    </>
  )
  if (item.children) {
    return (
      <>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(ROW, CLICK)}>
          {text}<ChevronDown aria-hidden className={cn(icon, open && 'rotate-180')} />
        </button>
        {open && (
          <ul className="border-b bg-muted/40 py-1 text-xs last:border-b-0">
            {item.children.map((c) => (
              <li key={c.href} className="truncate px-3.5 py-1 pl-11">
                {linked ? <Link href={c.href} className="hover:text-primary hover:underline">{c.text}</Link> : c.text}
              </li>
            ))}
          </ul>
        )}
      </>
    )
  }
  if (!linked || !item.href) return <div className={ROW}>{text}</div>
  return <Link href={item.href} className={cn(ROW, CLICK)}>{text}<ChevronRight aria-hidden className={icon} /></Link>
}

/** What to clear before closing the day. Lines at zero are left out. */
export function CloseTheDay({ data, onRetry }: { data: TodayData; onRetry: () => void }) {
  const failed: string[] = []
  const items: Item[] = []
  function add<T>(title: string, block: Block<T> | null, toItem: (value: T) => Omit<Item, 'title'>) {
    if (!block) return
    if (!block.ok) {
      failed.push(title)
      return
    }
    const item = { title, ...toItem(block.data) }
    if (item.count > 0) items.push(item)
  }

  add('Certificates to send', data.toSend, ({ waitingDays }) => ({
    count: waitingDays.length,
    days: waitingDays[0],
    note: waitingDays[0] ? `Oldest ${daysText(waitingDays[0])}` : 'All from today',
    href: '/certificates',
  }))
  add('Tins to label', data.tins, (count) => ({ count, note: 'Certified today, label not printed', href: '/samples/qc' }))
  add('Lots not linked to sys', data.syncIssues, (count) => ({ count, note: 'Open sync issues', href: '/admin/sys-sync' }))
  add('Rejected PSS, no new sample yet', data.rejectedPss, (rows) => {
    const text = (r: (typeof rows)[number]) => `${[r.client, r.label].filter(Boolean).join(' ')}, ${r.days === 0 ? 'today' : daysText(r.days)}`
    return rows.length === 1
      ? { count: 1, days: rows[0].days, note: text(rows[0]), href: certOpenHref(rows[0].certificateSampleId) }
      : {
          count: rows.length,
          days: rows[0]?.days,
          note: 'Rejected in the last 30 days',
          children: rows.map((r) => ({ href: certOpenHref(r.certificateSampleId), text: text(r) })),
        }
  })
  add('Pre-certificates on standby', data.standby, (count) => ({ count, note: 'Waiting for a container number', href: '/certificates/standby' }))

  return (
    <section aria-label="Before you close the day" className={PANEL}>
      <h2 className="border-b px-3.5 py-2.5 text-sm font-semibold">Before you close the day</h2>
      {items.map((item) => <Line key={item.title} item={item} linked={!data.readOnly} />)}
      {items.length === 0 && failed.length === 0 && <p className="p-3.5 text-xs text-muted-foreground">Nothing left to close</p>}
      {failed.length > 0 && (
        <div role="alert" className="space-y-1 p-3.5 text-xs text-muted-foreground">
          {failed.map((title) => <p key={title}>{title}: could not load.</p>)}
          <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={onRetry}>Try again</Button>
        </div>
      )}
    </section>
  )
}
