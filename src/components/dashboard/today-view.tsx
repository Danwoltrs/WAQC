'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Building2, Camera, Plus } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { INTAKE_DIALOG_CONTENT_CLASS } from '@/components/samples/sample-intake-dialog'
import { SampleIntakeForm } from '@/components/samples/sample-intake-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { TodayData } from '@/lib/dashboard/today'
import { CloseTheDay } from './close-the-day'
import { DashboardScanDialog } from './dashboard-scan-dialog'
import { OpenLots } from './open-lots'
import { CouldNotLoad, FirstLoad, longDate, durationText, PANEL, percentText } from './parts'
import { StageStrip, type StageFilter } from './stage-strip'
import { useDashboardData } from './use-dashboard-data'
import { WeeksChart } from './weeks-chart'

const ICON_ON_PHONE = 'max-sm:w-9 max-sm:px-0'

/** The main page: one laboratory's day. `labId` asks for another laboratory's; the server decides. */
export function TodayView({ labId }: { labId: string | null }) {
  const { data, error, reload } = useDashboardData<TodayData>(`/api/dashboard/today${labId ? `?lab=${encodeURIComponent(labId)}` : ''}`)
  const [filter, setFilter] = useState<StageFilter | null>(null)
  const [intakeOpen, setIntakeOpen] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [cardsPrinted, setCardsPrinted] = useState(false)
  const viewOnly = data ? data.readOnly : labId !== null

  const checkCards = useCallback(async () => {
    try {
      const res = await fetch('/api/samples/check-cards-printed')
      if (res.ok) setCardsPrinted((await res.json()).hasCardsPrinted === true)
    } catch {
      // The button just stays disabled.
    }
  }, [])
  useEffect(() => { void checkCards() }, [checkCards])

  const date = data && <span className="text-xs text-muted-foreground max-sm:hidden">{viewOnly ? longDate(data.date) : `${data.lab.city}, ${longDate(data.date)}`}</span>

  const actions = !viewOnly && (
    <>
      {data?.canSeeAllLabs && (
        <Button variant="outline" asChild className={ICON_ON_PHONE}>
          <Link href="/dashboard/all-labs" aria-label="All labs"><Building2 className="h-4 w-4" /><span className="hidden sm:inline">All labs</span></Link>
        </Button>
      )}
      <Button
        variant="outline" aria-label="Scan cards" className={ICON_ON_PHONE} disabled={!cardsPrinted}
        title={cardsPrinted ? 'Scan cupping cards' : 'Print cupping cards first'} onClick={() => setScanOpen(true)}
      >
        <Camera className="h-4 w-4" /><span className="hidden sm:inline">Scan cards</span>
      </Button>
      <Button aria-label="New sample" className={ICON_ON_PHONE} onClick={() => setIntakeOpen(true)}>
        <Plus className="h-4 w-4" /><span className="hidden sm:inline">New sample</span>
      </Button>
    </>
  )

  return (
    <>
      {viewOnly ? (
        <PageHeader
          back={{ label: 'Back to all labs', href: '/dashboard/all-labs' }}
          crumbs={[{ label: 'All labs', href: '/dashboard/all-labs' }, { label: data?.lab.city ?? 'Laboratory', badge: date }]}
          actions={<Badge variant="secondary">View only</Badge>}
        />
      ) : (
        <PageHeader crumbs={[{ label: 'Dashboard', badge: date }]} actions={actions} />
      )}

      <div className="space-y-4 p-4 sm:px-6">
        {!data ? (
          <FirstLoad error={error} onRetry={reload} />
        ) : (
          <>
            {error && <CouldNotLoad what="Could not refresh. These numbers may be out of date." onRetry={reload} className={PANEL} />}
            <StageStrip data={data} filter={filter} onFilter={setFilter} />
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
              <OpenLots data={data} filter={filter} onClear={() => setFilter(null)} onRetry={reload} />
              <div className="grid min-w-0 items-start gap-4 md:max-xl:grid-cols-2">
                <CloseTheDay data={data} onRetry={reload} />
                <LastWeeks data={data} onRetry={reload} />
              </div>
            </div>
          </>
        )}
      </div>

      <Dialog open={intakeOpen} onOpenChange={setIntakeOpen}>
        <DialogContent className={INTAKE_DIALOG_CONTENT_CLASS}>
          <DialogHeader className="sr-only">
            <DialogTitle>New Sample</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-auto flex-col">
            <SampleIntakeForm asDialog onCancel={() => setIntakeOpen(false)} onSuccess={() => { setIntakeOpen(false); reload() }} />
          </div>
        </DialogContent>
      </Dialog>
      <DashboardScanDialog open={scanOpen} onOpenChange={setScanOpen} onScoresSubmitted={() => { reload(); void checkCards() }} />
    </>
  )
}

function LastWeeks({ data, onRetry }: { data: TodayData; onRetry: () => void }) {
  const { weeks } = data
  return (
    <section aria-label="Last 12 weeks" className={PANEL}>
      <h2 className="px-3.5 pt-3 text-sm font-semibold">Last 12 weeks</h2>
      {!weeks.ok ? (
        <CouldNotLoad what="Could not load the last 12 weeks." onRetry={onRetry} />
      ) : (
        <div className="px-3.5 pb-3.5 pt-1">
          <WeeksChart weeks={weeks.data.weeks} size="small" />
          <dl className="mt-3 grid grid-cols-3 gap-2 border-t pt-3">
            {[
              ['approved', percentText(weeks.data.outcome.approvalRate)],
              ['to certificate', durationText(weeks.data.outcome.medianDays)],
              ['lots a week', String(weeks.data.lotsAWeek)],
            ].map(([name, value]) => (
              <div key={name} className="flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">{name}</dt>
                <dd className="text-sm font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  )
}
