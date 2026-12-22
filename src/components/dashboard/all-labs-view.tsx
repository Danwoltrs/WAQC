'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { PageHeader } from '@/components/layout/page-header'
import { Segmented } from '@/components/ui/segmented'
import type { AllLabsData, ClientResult } from '@/lib/dashboard/all-labs'
import type { AllLabsPeriod } from '@/lib/dashboard/periods'
import { cn } from '@/lib/utils'
import { ClientPanel } from './client-panel'
import { CouldNotLoad, durationText, FirstLoad, PANEL, percentText } from './parts'
import { ApprovalBar, count, HEAD, NUMBER, Reasons, TITLE, TotalsStrip } from './result-parts'
import { useDashboardData } from './use-dashboard-data'
import { WeeksChart } from './weeks-chart'

const PERIODS: Array<{ value: AllLabsPeriod; label: string }> = [
  { value: '4w', label: '4 weeks' },
  { value: '12w', label: '12 weeks' },
  { value: 'year', label: 'Year' },
]
const PERIOD_TEXT: Record<AllLabsPeriod, string> = { '4w': 'Last 4 weeks', '12w': 'Last 12 weeks', year: 'This year' }
const BEFORE: Record<AllLabsPeriod, string> = {
  '4w': 'in the 4 weeks before',
  '12w': 'in the 12 weeks before',
  year: 'by this day last year',
}

/** A middle value over this many days, received to certificate, is slow. */
const SLOW_DAYS = 3

/** Lots without a client share one row. */
const keyOf = (c: { id: string | null }) => c.id ?? 'none'

export function AllLabsView({ ownLabId }: { ownLabId: string }) {
  // In the address, so that coming back from a certificate lands on the same view.
  const params = useSearchParams()
  const [period, setPeriod] = useState<AllLabsPeriod>(() => PERIODS.find((p) => p.value === params?.get('period'))?.value ?? '12w')
  const [clientKey, setClientKey] = useState<string | null>(() => params?.get('client') ?? null)
  useEffect(() => {
    const query = new URLSearchParams({ period, ...(clientKey && { client: clientKey }) })
    window.history.replaceState(null, '', `?${query}`)
  }, [period, clientKey])
  const { data, error, reload } = useDashboardData<AllLabsData>(`/api/dashboard/all-labs?period=${period}`)
  const client = clientKey && data?.clients.find((c) => keyOf(c) === clientKey)

  return (
    <>
      <PageHeader
        back={{ label: 'Back to the dashboard', href: '/' }}
        crumbs={[{ label: 'Dashboard', href: '/' }, { label: 'All labs' }]}
        actions={<Segmented value={period} onValueChange={(next) => { setPeriod(next); setClientKey(null) }} options={PERIODS} aria-label="Period" />}
      />
      <div className="space-y-4 p-4 sm:px-6">
        {!data ? (
          <FirstLoad error={error} onRetry={reload} />
        ) : (
          <>
            {error && <CouldNotLoad what="Could not refresh. These numbers may be out of date." onRetry={reload} className={PANEL} />}
            <Totals data={data} />
            {/* Two columns side by side; below that, one column in the order given. */}
            <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
              <div className="contents xl:flex xl:flex-col xl:gap-4">
                <section aria-label="Lots decided per week" className={cn(PANEL, 'order-1 min-w-0 px-4 pb-3.5 pt-3')}>
                  <h2 className={cn(TITLE, 'mb-1')}>Lots decided per week</h2>
                  <WeeksChart key={data.period} weeks={data.weeks} size="large" />
                </section>
                <div className="order-3 min-w-0"><Clients clients={data.clients} onOpen={(c) => setClientKey(keyOf(c))} /></div>
              </div>
              <div className="contents xl:flex xl:flex-col xl:gap-4">
                <div className="order-2 min-w-0"><Laboratories labs={data.labs} ownLabId={ownLabId} /></div>
                <div className="order-4 min-w-0"><Reasons reasons={data.reasons} /></div>
              </div>
            </div>
            {client && <ClientPanel client={client} period={PERIOD_TEXT[data.period]} before={BEFORE[data.period]} onClose={() => setClientKey(null)} />}
          </>
        )}
      </div>
    </>
  )
}

function Totals({ data }: { data: AllLabsData }) {
  const { now, before } = data.outcome
  const totals = [
    { name: 'Received', value: count(data.received.now), note: `${count(data.received.before)} ${BEFORE[data.period]}` },
    { name: 'Decided', value: count(now.decided), note: `${count(now.approved)} approved, ${count(now.rejected)} rejected` },
    { name: 'Approved', value: percentText(now.approvalRate), note: before.approvalRate === null ? 'none before' : `${before.approvalRate}% before` },
    { name: 'Received to certificate', value: durationText(now.medianDays), note: before.medianDays === null ? 'none before' : `${durationText(before.medianDays)} before` },
  ]
  return <TotalsStrip totals={totals} />
}

function Laboratories({ labs, ownLabId }: { labs: AllLabsData['labs']; ownLabId: string }) {
  return (
    <section aria-label="Laboratories" className={cn(PANEL, 'min-w-0')}>
      <h2 className={cn(TITLE, 'border-b px-4 py-2.5')}>Laboratories</h2>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b text-xs">
            <th scope="col" className={cn(HEAD, 'pl-4 text-left')}>Lab</th>
            {['Open', 'Decided', 'Approved'].map((name) => <th key={name} scope="col" className={cn(HEAD, 'text-right')}>{name}</th>)}
            <th scope="col" className={cn(HEAD, 'pr-4 text-right')}>Days</th>
          </tr>
        </thead>
        <tbody>
          {labs.map((lab) => (
            <tr key={lab.id ?? 'none'} className="h-[42px] border-b hover:bg-accent">
              <td className="px-2 pl-4 font-semibold">
                {lab.id === null ? lab.city : (
                  <Link href={lab.id === ownLabId ? '/' : `/?lab=${encodeURIComponent(lab.id)}`} className="hover:text-primary hover:underline">{lab.city}</Link>
                )}
              </td>
              <td className={NUMBER}>{count(lab.open)}</td>
              <td className={NUMBER}>{count(lab.decided)}</td>
              <td className={NUMBER}>{percentText(lab.approvalRate)}</td>
              <td className={cn(NUMBER, 'pr-4', (lab.medianDays ?? 0) > SLOW_DAYS && 'text-amber-700 dark:text-amber-400')}>{lab.medianDays ?? '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-2.5 text-xs text-muted-foreground">Days = received to certificate, middle value. Click a lab to open its day, view only.</p>
    </section>
  )
}

function Clients({ clients, onOpen }: { clients: ClientResult[]; onOpen: (client: ClientResult) => void }) {
  return (
    <section aria-label="Clients" className={cn(PANEL, 'min-w-0')}>
      <div className="flex flex-wrap items-baseline gap-2 border-b px-4 py-2.5">
        <h2 className={TITLE}>Clients</h2>
        {clients.length > 0 && <span className="text-xs text-muted-foreground">lowest approval first, click one for its suppliers and rejections</span>}
      </div>
      {clients.length === 0 ? (
        <p className="p-4 text-xs text-muted-foreground">Nothing decided in this period</p>
      ) : (
        <table className="w-full table-fixed border-collapse text-xs">
          <thead>
            <tr className="border-b">
              <th scope="col" className={cn(HEAD, 'pl-4 text-left sm:w-[24%]')}>Client</th>
              <th scope="col" className={cn(HEAD, 'w-14 text-right sm:w-[9%]')}>Lots</th>
              <th scope="col" className={cn(HEAD, 'text-right max-sm:hidden sm:w-[13%]')}>Bags</th>
              <th scope="col" className={cn(HEAD, 'text-left sm:w-[28%] sm:pl-5')}>Approved</th>
              <th scope="col" className={cn(HEAD, 'text-left max-sm:hidden sm:pl-5')}>Main reason</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={keyOf(c)} onClick={() => onOpen(c)} className="h-[33px] cursor-pointer border-b last:border-b-0 hover:bg-accent">
                <td className="truncate px-2 pl-4 font-semibold" title={c.name}>
                  {/* The row takes the click; the button is there for the keyboard. */}
                  <button type="button" className="rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{c.name}</button>
                </td>
                <td className={NUMBER}>{count(c.lots)}</td>
                <td className={cn(NUMBER, 'max-sm:hidden')}>{count(c.bags)}</td>
                <td className="px-2 pr-4 sm:pl-5">
                  <ApprovalBar rate={c.approvalRate} />
                </td>
                <td className="truncate px-2 text-muted-foreground max-sm:hidden sm:pl-5" title={c.mainReason ?? undefined}>{c.mainReason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
