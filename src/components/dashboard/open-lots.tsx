'use client'

import { useState } from 'react'
import Link from 'next/link'
import { certOpenHref, sampleOpenHref } from '@/components/command-palette/selection'
import { Button } from '@/components/ui/button'
import type { DecidedRow, OpenLotRow, TodayData } from '@/lib/dashboard/today'
import { cn } from '@/lib/utils'
import { CouldNotLoad, PANEL, shortDate, TypeTag, waitText } from './parts'
import { DAY_VIEWS, type DayView } from './day-views'
import type { StageFilter } from './stage-strip'

const FIRST_ROWS = 9
/** On a phone a row becomes two lines: lot and wait, then client and next step. */
const ROW = 'border-b last:border-b-0 hover:bg-accent max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:px-3.5 max-sm:py-2'
const CELL = 'truncate px-2 max-sm:p-0 max-sm:leading-5 sm:h-[33px]'
const WIDE = 'text-muted-foreground max-sm:hidden'
const TITLE = 'flex flex-wrap items-center gap-2 border-b px-3.5 py-2.5'

function LotName({ label, href }: { label: string; href: string | null }) {
  const className = 'font-semibold text-foreground'
  return href ? <Link href={href} className={cn(className, 'hover:text-primary hover:underline')}>{label}</Link> : <span className={className}>{label}</span>
}

function Cells({ row, href }: { row: OpenLotRow | DecidedRow; href: string | null }) {
  return (
    <>
      <td className={cn(CELL, 'max-sm:order-1 sm:pl-3.5')} title={row.label}><LotName label={row.label} href={href} /></td>
      <td className={cn(CELL, WIDE)}>
        <TypeTag type={row.sampleType} />
      </td>
      <td className={cn(CELL, 'max-sm:order-3')} title={row.client ?? undefined}>{row.client ?? 'No client'}</td>
      <td className={cn(CELL, WIDE)} title={row.quality ?? undefined}>{row.quality}</td>
      <td className={cn(CELL, WIDE)} title={row.seller ?? undefined}>{row.seller}</td>
    </>
  )
}

function Columns({ hidden, last }: { hidden?: boolean; last: string[] }) {
  const head = 'h-[30px] px-2 text-left font-medium text-muted-foreground'
  return (
    <thead className={cn('max-sm:sr-only', hidden && 'sr-only')}>
      <tr className="border-b">
        {['Lot', 'Type', 'Client', 'Quality', 'Seller', ...last].map((name, i) => (
          <th key={name} scope="col" className={cn(head, i === 0 && 'pl-3.5', name === 'Waiting' && 'pr-3.5 text-right')}>{name}</th>
        ))}
      </tr>
    </thead>
  )
}

const WIDTHS = ['19%', '7%', '13%', '20%', '13%']
const Widths = ({ last }: { last: string[] }) => (
  <colgroup className="max-sm:hidden">{[...WIDTHS, ...last].map((width, i) => <col key={i} style={{ width }} />)}</colgroup>
)

/** What is waiting, longest first, then what was decided on the days in view. */
export function OpenLots({ data, view, decidedLots, filter, onClear, onRetry }: { data: TodayData; view: DayView; decidedLots: DecidedRow[] | null; filter: StageFilter | null; onClear: () => void; onRetry: () => void }) {
  const [all, setAll] = useState(false)
  const [allDecided, setAllDecided] = useState(false)
  const { open, readOnly } = data
  const showOpen = filter !== 'decided'
  const showDecided = filter === null || filter === 'decided'

  const rows = open.ok ? open.data.filter((l) => filter === null || l.stage === filter) : []
  const shown = all ? rows : rows.slice(0, FIRST_ROWS)
  const decided = decidedLots ?? []
  const shownDecided = view === 'today' || allDecided ? decided : decided.slice(0, FIRST_ROWS)
  const dated = view !== 'today'
  const table = 'w-full table-fixed border-collapse text-xs max-sm:block sm:min-w-[720px]'

  return (
    <section aria-label="Lots" className={cn(PANEL, 'min-w-0')}>
      {showOpen && (
        <>
          <div className={TITLE}>
            <h2 className="text-sm font-semibold">Open lots</h2>
            {rows.length > 0 && (
              <span className="text-xs text-muted-foreground">
                longest wait first{shown.length < rows.length ? `, ${shown.length} of ${rows.length}` : ''}
              </span>
            )}
            {filter && <Button variant="outline" size="sm" className="ml-auto h-7 px-2.5 text-xs" onClick={onClear}>Clear filter</Button>}
          </div>
          {!open.ok ? (
            <CouldNotLoad what="Could not load the open lots." onRetry={onRetry} />
          ) : rows.length === 0 ? (
            <p className="p-3.5 text-xs text-muted-foreground">Nothing waiting</p>
          ) : (
            <div className="overflow-x-auto">
              <table className={table}>
                <Widths last={['19%', '9%']} />
                <Columns last={['Next step', 'Waiting']} />
                <tbody className="max-sm:block">
                  {shown.map((row) => (
                    <tr key={row.id} className={ROW}>
                      <Cells row={row} href={readOnly ? null : sampleOpenHref(row.id)} />
                      <td className={cn(CELL, 'max-sm:order-4 max-sm:text-right')}>{row.nextStep}</td>
                      <td className={cn(CELL, 'text-right tabular-nums max-sm:order-2 sm:pr-3.5', waitText(row.waitingDays))}>
                        {row.waitingDays === 0 ? 'today' : `${row.waitingDays} d`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > FIRST_ROWS && (
            <div className="border-t px-3.5 py-2">
              <Button variant="ghost" size="sm" className="-ml-2 h-7 px-2 text-xs" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show all ${rows.length}`}
              </Button>
            </div>
          )}
        </>
      )}

      {showDecided && (dated || !decidedLots || decided.length > 0 || filter === 'decided') && (
        <>
          <div className={cn(TITLE, showOpen && 'border-t')}>
            <h2 className="text-sm font-semibold">{DAY_VIEWS[view].decidedTitle}</h2>
            {shownDecided.length < decided.length && <span className="text-xs text-muted-foreground">newest first, {shownDecided.length} of {decided.length}</span>}
            {filter && <Button variant="outline" size="sm" className="ml-auto h-7 px-2.5 text-xs" onClick={onClear}>Clear filter</Button>}
          </div>
          {!decidedLots ? (
            <CouldNotLoad what="Could not load the decided lots." onRetry={onRetry} />
          ) : decided.length === 0 ? (
            <p className="p-3.5 text-xs text-muted-foreground">{dated ? 'Nothing decided' : 'Nothing decided yet'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className={table}>
                <Widths last={dated ? ['20%', '8%'] : ['28%']} />
                <Columns hidden last={dated ? ['Result', 'Date'] : ['Result']} />
                <tbody className="max-sm:block">
                  {shownDecided.map((row) => {
                    const result = row.rejected ? `Rejected${row.reason ? `: ${row.reason}` : ''}` : 'Approved'
                    return (
                      <tr key={row.lotId} className={ROW}>
                        <Cells row={row} href={readOnly ? null : certOpenHref(row.certificateSampleId)} />
                        <td className={cn(CELL, 'max-sm:order-2')} title={result}>
                          <span aria-hidden className={cn('mr-2 inline-block h-2 w-2', row.rejected ? 'rounded-[1px] bg-[#ef4444]' : 'rounded-full bg-primary')} />
                          {result}
                        </td>
                        {dated && <td className={cn(CELL, 'text-right text-muted-foreground max-sm:order-4 sm:pr-3.5')}>{shortDate(row.day)}</td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {dated && decided.length > FIRST_ROWS && (
            <div className="border-t px-3.5 py-2">
              <Button variant="ghost" size="sm" className="-ml-2 h-7 px-2 text-xs" onClick={() => setAllDecided(!allDecided)}>
                {allDecided ? 'Show fewer' : `Show all ${decided.length}`}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
