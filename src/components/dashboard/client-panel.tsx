'use client'

import * as DialogPrimitive from '@radix-ui/react-dialog'
import Link from 'next/link'
import { X } from 'lucide-react'
import { certOpenHref } from '@/components/command-palette/selection'
import type { ClientResult } from '@/lib/dashboard/all-labs'
import { cn } from '@/lib/utils'
import { PANEL, shortDate, TypeTag } from './parts'
import { ApprovalBar, count, HEAD, NUMBER, Reasons, TITLE, TotalsStrip } from './result-parts'

/** One client over the chosen period: its suppliers, and every lot rejected. */
export function ClientPanel({ client, period, before, onClose }: { client: ClientResult; period: string; before: string; onClose: () => void }) {
  const rejected = client.rejections.length
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-background shadow-2xl duration-200 data-[state=open]:animate-in data-[state=open]:slide-in-from-right sm:w-[760px] sm:max-w-[95vw]"
        >
          <div className="flex shrink-0 items-start justify-between gap-4 border-b px-4 py-3.5 sm:px-6">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-base font-semibold leading-tight">{client.name}</DialogPrimitive.Title>
              <p className="mt-0.5 text-xs text-muted-foreground">{period}, all labs</p>
            </div>
            <DialogPrimitive.Close
              aria-label="Close"
              className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:px-6">
            <TotalsStrip
              totals={[
                { name: 'Lots', value: count(client.lots), note: `${count(client.before.lots)} ${before}` },
                { name: 'Bags', value: count(client.bags), note: 'of 60 kg' },
                { name: 'Approved', value: `${client.approvalRate}%`, note: client.before.approvalRate === null ? 'none before' : `${client.before.approvalRate}% before` },
                { name: 'Rejected', value: count(rejected), note: rejected === 1 ? 'lot' : 'lots' },
              ]}
            />
            <Suppliers suppliers={client.suppliers} />
            <Reasons reasons={client.reasons} />
            {rejected > 0 && <RejectedLots rejections={client.rejections} />}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Suppliers({ suppliers }: { suppliers: ClientResult['suppliers'] }) {
  return (
    <section aria-label="Suppliers" className={PANEL}>
      <div className="flex flex-wrap items-baseline gap-2 border-b px-4 py-2.5">
        <h2 className={TITLE}>Suppliers</h2>
        {suppliers.length > 1 && <span className="text-xs text-muted-foreground">lowest approval first</span>}
      </div>
      <table className="w-full table-fixed border-collapse text-xs">
        <thead>
          <tr className="border-b">
            <th scope="col" className={cn(HEAD, 'pl-4 text-left sm:w-[24%]')}>Supplier</th>
            <th scope="col" className={cn(HEAD, 'w-12 text-right sm:w-[9%]')}>Lots</th>
            <th scope="col" className={cn(HEAD, 'text-right max-sm:hidden sm:w-[12%]')}>Bags</th>
            <th scope="col" className={cn(HEAD, 'w-[70px] text-right sm:w-[12%]')}>Rejected</th>
            <th scope="col" className={cn(HEAD, 'pr-4 text-left sm:w-[22%] sm:pl-5')}>Approved</th>
            <th scope="col" className={cn(HEAD, 'text-left max-sm:hidden')}>Main reason</th>
          </tr>
        </thead>
        <tbody>
          {suppliers.map((s) => (
            <tr key={s.name} className="h-[33px] border-b last:border-b-0">
              <td className="truncate px-2 pl-4 font-semibold" title={s.name}>{s.name}</td>
              <td className={NUMBER}>{count(s.lots)}</td>
              <td className={cn(NUMBER, 'max-sm:hidden')}>{count(s.bags)}</td>
              <td className={cn(NUMBER, s.rejected === 0 && 'text-muted-foreground')}>{count(s.rejected)}</td>
              <td className="px-2 pr-4 sm:pl-5"><ApprovalBar rate={s.approvalRate} /></td>
              <td className="truncate px-2 text-muted-foreground max-sm:hidden" title={s.mainReason ?? undefined}>{s.mainReason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** On a phone a row becomes three lines: lot and date, supplier, reasons. */
const CELL = 'px-2 max-sm:p-0 max-sm:leading-5 sm:py-2 align-top'

function RejectedLots({ rejections }: { rejections: ClientResult['rejections'] }) {
  // The lab is worth a mention only when they are not all from the same one.
  const showLab = new Set(rejections.map((r) => r.lab)).size > 1
  return (
    <section aria-label="Rejected lots" className={PANEL}>
      <div className="flex flex-wrap items-baseline gap-2 border-b px-4 py-2.5">
        <h2 className={TITLE}>Rejected lots</h2>
        <span className="text-xs text-muted-foreground">newest first</span>
      </div>
      <table className="w-full table-fixed border-collapse text-xs max-sm:block">
        <thead className="max-sm:sr-only">
          <tr className="border-b">
            <th scope="col" className={cn(HEAD, 'pl-4 text-left sm:w-[29%]')}>Lot</th>
            <th scope="col" className={cn(HEAD, 'text-left sm:w-[17%]')}>Supplier</th>
            <th scope="col" className={cn(HEAD, 'text-left sm:w-[20%]')}>Quality</th>
            <th scope="col" className={cn(HEAD, 'text-left')}>Rejected for</th>
            <th scope="col" className={cn(HEAD, 'pr-4 text-right sm:w-[11%]')}>Date</th>
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {rejections.map((r) => (
            <tr key={r.certificateSampleId} className="border-b last:border-b-0 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:px-4 max-sm:py-2">
              <td className={cn(CELL, 'max-sm:order-1 sm:pl-4')}>
                <Link href={certOpenHref(r.certificateSampleId)} className="mr-2 font-semibold hover:text-primary hover:underline">{r.label}</Link>
                <TypeTag type={r.sampleType} />
                {showLab && r.lab && <span className="block text-muted-foreground">{r.lab}</span>}
              </td>
              <td className={cn(CELL, 'max-sm:order-3 max-sm:col-span-2')}>{r.seller ?? 'No seller'}</td>
              <td className={cn(CELL, 'text-muted-foreground max-sm:hidden')}>{r.quality}</td>
              <td className={cn(CELL, 'max-sm:order-4 max-sm:col-span-2 max-sm:text-muted-foreground')}>{r.reasons.join(', ')}</td>
              <td className={cn(CELL, 'whitespace-nowrap text-right text-muted-foreground max-sm:order-2 sm:pr-4')}>{shortDate(r.day)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
