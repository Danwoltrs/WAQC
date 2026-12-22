'use client'

import { useState } from 'react'
import Link from 'next/link'
import { PageHeader } from '@/components/layout/page-header'
import { Segmented } from '@/components/ui/segmented'
import type { AllLabsData } from '@/lib/dashboard/all-labs'
import type { AllLabsPeriod } from '@/lib/dashboard/periods'
import { cn } from '@/lib/utils'
import { CouldNotLoad, durationText, FirstLoad, PANEL, percentText } from './parts'
import { useDashboardData } from './use-dashboard-data'
import { REJECTED_FILL, WeeksChart } from './weeks-chart'

const PERIODS: Array<{ value: AllLabsPeriod; label: string }> = [
  { value: '4w', label: '4 weeks' },
  { value: '12w', label: '12 weeks' },
  { value: 'year', label: 'Year' },
]
const BEFORE: Record<AllLabsPeriod, string> = {
  '4w': 'in the 4 weeks before',
  '12w': 'in the 12 weeks before',
  year: 'by this day last year',
}

/** Approval under this is worth a look. */
const LOW_APPROVAL = 80
/** A middle value over this many days, received to certificate, is slow. */
const SLOW_DAYS = 3

const TITLE = 'text-sm font-semibold'
const HEAD = 'h-[30px] px-2 font-medium text-muted-foreground'
const NUMBER = 'px-2 text-right tabular-nums'
const count = (n: number) => n.toLocaleString('en-US')

export function AllLabsView({ ownLabId }: { ownLabId: string }) {
  const [period, setPeriod] = useState<AllLabsPeriod>('12w')
  const { data, error, reload } = useDashboardData<AllLabsData>(`/api/dashboard/all-labs?period=${period}`)

  return (
    <>
      <PageHeader
        back={{ label: 'Back to the dashboard', href: '/' }}
        crumbs={[{ label: 'Dashboard', href: '/' }, { label: 'All labs' }]}
        actions={<Segmented value={period} onValueChange={setPeriod} options={PERIODS} aria-label="Period" />}
      />
      <div className="space-y-4 p-4 sm:px-6">
        {!data ? (
          <FirstLoad error={error} onRetry={reload} />
        ) : (
          <>
            {error && <CouldNotLoad what="Could not refresh. These numbers may be out of date." onRetry={reload} className={PANEL} />}
            <Totals data={data} />
            <div className="grid items-start gap-4 xl:grid-cols-[3fr_2fr]">
              <section aria-label="Lots decided per week" className={cn(PANEL, 'min-w-0 px-4 pb-3.5 pt-3')}>
                <h2 className={cn(TITLE, 'mb-1')}>Lots decided per week</h2>
                <WeeksChart key={data.period} weeks={data.weeks} size="large" />
              </section>
              <Laboratories labs={data.labs} ownLabId={ownLabId} />
              <Clients clients={data.clients} />
              <Reasons reasons={data.reasons} />
            </div>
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
  return (
    <section aria-label="Totals" className={cn(PANEL, 'grid grid-cols-2 lg:grid-cols-4')}>
      {totals.map((t) => (
        <div key={t.name} className="min-w-0 px-4 py-3 shadow-[1px_0_0_hsl(var(--border)),0_1px_0_hsl(var(--border))]">
          <div className="text-xs font-medium text-muted-foreground">{t.name}</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className="text-2xl font-semibold leading-[30px] tabular-nums">{t.value}</span>
            <span className="text-xs text-muted-foreground">{t.note}</span>
          </div>
        </div>
      ))}
    </section>
  )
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

function Clients({ clients }: { clients: AllLabsData['clients'] }) {
  return (
    <section aria-label="Clients" className={cn(PANEL, 'min-w-0')}>
      <div className="flex flex-wrap items-baseline gap-2 border-b px-4 py-2.5">
        <h2 className={TITLE}>Clients</h2>
        {clients.length > 0 && <span className="text-xs text-muted-foreground">lowest approval first</span>}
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
              <tr key={c.id ?? 'none'} className="h-[33px] border-b last:border-b-0 hover:bg-accent">
                <td className="truncate px-2 pl-4 font-semibold" title={c.name}>{c.name}</td>
                <td className={NUMBER}>{count(c.lots)}</td>
                <td className={cn(NUMBER, 'max-sm:hidden')}>{count(c.bags)}</td>
                <td className="px-2 pr-4 sm:pl-5">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <span
                        data-low={c.approvalRate < LOW_APPROVAL || undefined}
                        className={cn('block h-full rounded-full', c.approvalRate < LOW_APPROVAL ? REJECTED_FILL : 'bg-muted-foreground/40')}
                        style={{ width: `${c.approvalRate}%` }}
                      />
                    </span>
                    <span className="w-9 text-right tabular-nums">{c.approvalRate}%</span>
                  </span>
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

function Reasons({ reasons }: { reasons: AllLabsData['reasons'] }) {
  const total = reasons.reduce((n, r) => n + r.count, 0)
  const most = Math.max(1, ...reasons.map((r) => r.count))
  return (
    <section aria-label="Why lots were rejected" className={cn(PANEL, 'min-w-0 px-4 pb-3.5 pt-3')}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className={TITLE}>Why lots were rejected</h2>
        {total > 0 && <span className="text-xs text-muted-foreground">{count(total)} {total === 1 ? 'lot' : 'lots'}, by worst reason</span>}
      </div>
      {total === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No lot was rejected in this period</p>
      ) : (
        <ul className="mt-3 space-y-2.5 text-[13px]">
          {reasons.map((r) => (
            <li key={r.label} className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-2.5">
              <span className="truncate" title={r.label}>{r.label}</span>
              <span className="flex items-center gap-2 pr-8">
                <span aria-hidden className="h-3.5 min-w-[3px] rounded-r-[4px] bg-muted-foreground/40" style={{ width: `${(r.count / most) * 100}%` }} />
                <span className="text-xs tabular-nums">{count(r.count)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
