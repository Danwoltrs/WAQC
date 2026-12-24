'use client'

import { forwardRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { cn } from '@/lib/utils'
import { formatDayMonth, formatShipMonth } from '@/lib/ss-tracker/dates'
import { ordinal } from '@/lib/ss-tracker/derive-status'
import { containerStepText, etdText, finishedText, historyOf, legLine } from '@/lib/ss-tracker/drawer-text'
import type { NextStep, SsRow } from '@/lib/ss-tracker/types'
import { PssLine } from './ss-hover-card'

// The sections of the row drawer (spec §3), top to bottom. Presentational: the drawer owns every change.

const SECTION_TITLE = 'text-[11px] font-semibold uppercase tracking-wider text-muted-foreground'
const SMALL = 'text-[11px] text-muted-foreground'
const ALARM = 'text-red-600 dark:text-red-400'

/** Client · client ref · ship month; the Wolthers nr large; shipper · quality · bags · containers; the close button. */
export const DrawerHeader = forwardRef<HTMLButtonElement, { row: SsRow; onClose: () => void }>(function DrawerHeader({ row, onClose }, closeRef) {
  const finished = finishedText(row)
  const leg = row.legCount != null && row.legCount > 1 ? `${row.legIndex}/${row.legCount}` : null
  const goods = [
    row.shipperName,
    row.quality,
    row.bags != null ? `${row.bags} bags` : null,
    `${row.containersExpected} cont.`,
  ].filter(Boolean).join(' · ')
  return (
    <div className="flex items-start gap-3 border-b border-border py-3 pl-5 pr-3">
      <div className="min-w-0 flex-1">
        <p className={cn(SMALL, 'truncate')}>
          {[row.clientName, row.clientRef, row.shipMonth ? `ship ${formatShipMonth(row.shipMonth)}` : null].filter(Boolean).join(' · ')}
        </p>
        <h2 className="mt-0.5 text-[17px] font-semibold leading-tight">
          {row.contractLabel}
          {leg && <span className="font-normal text-muted-foreground">{` · ${leg}`}</span>}
        </h2>
        <p className="mt-0.5 text-[12px] text-muted-foreground">{goods}</p>
        {finished && <p className={cn('mt-1 text-[12px] font-medium', finished.alarm && ALARM)}>{finished.text}</p>}
      </div>
      <Button ref={closeRef} type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
        <X aria-hidden />
      </Button>
    </div>
  )
})

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={SMALL}>{label}</dt>
      <dd className="truncate">{children}</dd>
    </div>
  )
}

/** Vessel, ETD, booking, the container step and SS received from sys; the other legs; logistics' last ask. */
export function LogisticsSection({ row, onOpenRow }: { row: SsRow; onOpenRow: (rowKey: string) => void }) {
  const received = (
    <>
      {row.ssReceived}/{row.containersExpected}
      {row.ssRejected > 0 && <span className={ALARM}>{` · ${row.ssRejected} rejected`}</span>}
    </>
  )
  return (
    <section aria-label="Logistics" className="flex flex-col gap-2">
      {row.linkedToSys ? (
        <dl className="grid grid-cols-2 gap-x-3.5 gap-y-2">
          <Fact label="Vessel">{row.vessel?.trim() || 'not set'}</Fact>
          <Fact label="ETD">{etdText(row)}</Fact>
          <Fact label="Booking">{row.booking?.trim() || '—'}</Fact>
          <Fact label="Container">{containerStepText(row)}</Fact>
          <Fact label="SS received">{received}</Fact>
        </dl>
      ) : (
        <>
          <p className="rounded-[var(--radius-container)] bg-muted/60 px-3 py-2.5">No sys contract. Ship month and containers come from the PSS.</p>
          <dl><Fact label="SS received">{received}</Fact></dl>
        </>
      )}
      {row.logisticsAskedOn && <p className={SMALL}>Logistics asked the shipper {formatDayMonth(row.logisticsAskedOn)}</p>}
      {row.otherLegs.length > 0 && (
        <ul aria-label="Other legs" className="flex flex-col gap-0.5">
          {row.otherLegs.map(leg => (
            <li key={leg.rowKey}>
              <button type="button" onClick={() => onOpenRow(leg.rowKey)} className="text-left text-primary hover:underline">
                {legLine(leg, row.legCount)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Every PSS of the contract, as the hover card lists them. */
export function PssSection({ row }: { row: SsRow }) {
  return (
    <section aria-label="PSS" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className={SECTION_TITLE}>PSS</h3>
        <span className="font-semibold">Approved on {ordinal(row.approvedOnNth)} sample</span>
      </div>
      <ul className="space-y-1.5 text-[12px] leading-snug">
        {row.pss.map((p, i) => <PssLine key={i} item={p} nth={i + 1} />)}
      </ul>
    </section>
  )
}

const NEXT_OPTIONS = [{ value: 'collect' as const, label: 'We collect' }, { value: 'send' as const, label: 'They send' }]

/** The confirmed stuffing date, who confirmed it, and who draws the SS. Only for a row with a confirmed date. */
export function StuffingSection({ row, disabled, onEdit, onNext }: {
  row: SsRow & { stuffing: NonNullable<SsRow['stuffing']> }
  disabled: boolean
  onEdit: () => void
  onNext: (next: NextStep) => void
}) {
  const { stuffing } = row
  const day = formatDayMonth(stuffing.date)
  const confirmed = `confirmed${stuffing.confirmedByName ? ` by ${stuffing.confirmedByName}` : ''} ${formatDayMonth(stuffing.confirmedAt)}`
  const hint = row.nextStep === 'collect'
    ? `On the Pickups tab for ${day}. Clears when the SS is registered.`
    : row.nextStep === 'send'
      ? 'Sends a second email asking them to send the SS to the lab, counted 1st, 2nd, 3rd like the stuffing request.'
      : 'Pick one. The row stays under Check reply until you do.'
  return (
    <section aria-label="Stuffing" className="flex flex-col gap-2 rounded-[var(--radius-container)] border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold">Stuffing {day}{stuffing.time ? ` ${stuffing.time}` : ''}</h3>
          <p className={SMALL}>{[stuffing.place, confirmed.trim()].filter(Boolean).join(' · ')}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} disabled={disabled}>Edit</Button>
      </div>
      <Segmented
        size="sm"
        aria-label="Who draws the SS"
        className="self-start"
        value={row.nextStep}
        onValueChange={onNext}
        options={NEXT_OPTIONS}
        disabled={disabled}
      />
      <p className={SMALL}>{hint}</p>
    </section>
  )
}

const DOT = { urgent: 'bg-red-600', confirmed: 'bg-primary', plain: 'bg-muted-foreground/50' } as const

/** The row's requests and the changes made on it by hand (stuffing date, next step, close, reopen, match), newest first. */
export function RequestsSection({ row }: { row: SsRow }) {
  const lines = historyOf(row)
  return (
    <section aria-label="Request history" className="flex flex-col gap-1.5">
      <h3 className={SECTION_TITLE}>Requests</h3>
      {lines.length === 0 ? (
        <p className={SMALL}>No request yet.</p>
      ) : (
        <ul aria-label="Requests" className="flex flex-col gap-1.5">
          {lines.map((line, i) => (
            <li key={`${line.at}-${i}`} className="flex gap-2.5">
              <span aria-hidden className={cn('mt-[5px] size-2 shrink-0 rounded-full', DOT[line.dot])} />
              <span className="min-w-0 break-words">{line.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
