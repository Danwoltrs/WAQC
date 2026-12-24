'use client'

import { useEffect, useId, useState, type ReactNode } from 'react'
import { useAuth } from '@/components/providers/auth-provider'
import { RecipientChips } from '@/components/samples/approval/recipient-chips'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { HOUSE_CC } from '@/lib/approval-notification/resolve-panels'
import { formatDayMonth } from '@/lib/ss-tracker/dates'
import { ordinal } from '@/lib/ss-tracker/derive-status'
import type { RequestKind, SsRow } from '@/lib/ss-tracker/types'
import { logWarningText, useAskRequest, type AskLang } from './use-ask-request'

interface Props {
  open: boolean
  kind: RequestKind
  /** The ticked rows; finished, unknown and shipperless ones are left out here. */
  rowKeys: string[]
  /** The page's rows: they say which shipper each ticked row is of. */
  rows: SsRow[]
  /** The lab view the rows are of (`?lab=`); null for the user's own. */
  lab: string | null
  onClose: () => void
  /** At least one email went out: the page reads the rows again. */
  onSent: () => void
}

/** One email: one shipper's rows of one laboratory (the server refuses two labs in one email). */
interface AskGroup { key: string; shipperId: string; shipperName: string; rows: SsRow[] }
interface AskPlan { groups: AskGroup[]; finishedLeftOut: number; noShipperLeftOut: number }

const LANGS: { value: AskLang; label: string }[] = [{ value: 'en', label: 'EN' }, { value: 'pt', label: 'PT' }]
const CHIP = 'rounded-[var(--radius-badge)] px-1.5 py-0.5 text-xs font-semibold'
const MUTED_CHIP = `${CHIP} bg-muted text-muted-foreground`
const URGENT_CHIP = `${CHIP} border border-red-200 bg-red-100 text-red-700 dark:border-red-900/60 dark:bg-red-900/30 dark:text-red-300`

/**
 * One email per shipper and laboratory: the ticked rows that are still open, grouped by shipper and lab
 * in the order first ticked. A finished row, or one no longer on the page, is left out, as is a row with
 * no shipper. The title names the shipper only: a row carries no lab name.
 */
function planAsk(rowKeys: string[], rows: SsRow[]): AskPlan {
  const byKey = new Map(rows.map((r) => [r.rowKey, r]))
  const groups = new Map<string, AskGroup>()
  let finishedLeftOut = 0
  let noShipperLeftOut = 0
  for (const rowKey of new Set(rowKeys)) {
    const row = byKey.get(rowKey)
    if (!row || row.finished != null) finishedLeftOut++
    else if (!row.shipperId) noShipperLeftOut++
    else {
      const key = `${row.shipperId}|${row.laboratoryId ?? ''}`
      const group = groups.get(key) ?? { key, shipperId: row.shipperId, shipperName: row.shipperName, rows: [] }
      group.rows.push(row)
      groups.set(key, group)
    }
  }
  return { groups: [...groups.values()], finishedLeftOut, noShipperLeftOut }
}

function leftOutLines({ finishedLeftOut: f, noShipperLeftOut: s }: AskPlan): string[] {
  const lines: string[] = []
  if (f > 0) lines.push(f === 1 ? '1 finished row was left out.' : `${f} finished rows were left out.`)
  if (s > 0) lines.push(s === 1 ? '1 row without a shipper was left out.' : `${s} rows without a shipper were left out.`)
  return lines
}

/**
 * "43163/26 · IR0008993-1": the Wolthers nr (with the leg when there are several), then the client ref,
 * then "logistics asked 19/12" when logistics asked the shipper about this leg lately (so nobody asks twice).
 */
function rowLabel(r: SsRow): string {
  const leg = r.legCount != null && r.legCount > 1 ? ` (leg ${r.legIndex}/${r.legCount})` : ''
  const asked = r.logisticsAskedOn ? `logistics asked ${formatDayMonth(r.logisticsAskedOn)}` : null
  return [`${r.contractLabel}${leg}`, r.clientRef, asked].filter(Boolean).join(' · ')
}

const askText = (kind: RequestKind) => (kind === 'stuffing' ? 'for the stuffing date' : 'to send the SS')

/** The email as the shipper reads it, in a frame that runs nothing and reaches nothing. */
const frameDoc = (html: string) =>
  `<!doctype html><html><head><meta charset="utf-8"/></head><body style="margin:0;padding:20px 22px;background:#fff;color:#000;font-family:Inter,system-ui,sans-serif;font-size:13px;line-height:1.55">${html}</body></html>`

const inList = (list: string[], email: string) => list.some((e) => e.toLowerCase() === email.toLowerCase())

/**
 * The request composer: asks a shipper for the stuffing date, or to send the SS, for the ticked rows.
 * Rows of several shippers (or of one shipper in two labs) are asked one email after the other (`1 of 2`).
 * Each email is previewed by the server, which also sends it from the QC mailbox, head office copied.
 */
export function SsAskDialog({ open, ...rest }: Props) {
  // Mounted on open: every opening starts a new walk from the rows ticked now.
  return open ? <AskWalk {...rest} /> : null
}

function AskWalk({ kind, rowKeys, rows, lab, onClose, onSent }: Omit<Props, 'open'>) {
  // Fixed when the dialog opens: rows read again behind it do not reshuffle the walk.
  const [plan] = useState(() => planAsk(rowKeys, rows))
  const [index, setIndex] = useState(0)
  const [sentAny, setSentAny] = useState(false)
  const [busy, setBusy] = useState(false)
  const count = plan.groups.length
  const group = plan.groups[index] ?? null
  const leftOut = leftOutLines(plan)

  // Never while a send is out; once anything went out, closing reloads the rows.
  const close = () => {
    if (busy) return
    if (sentAny) onSent()
    else onClose()
  }
  const next = () => (index + 1 < count ? setIndex(index + 1) : onSent())

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent
        aria-describedby={undefined}
        className="flex h-[min(660px,90vh)] w-[95vw] max-w-[820px] flex-col gap-0 overflow-hidden rounded-[var(--radius-container)] p-0 sm:p-0"
      >
        {group ? (
          <AskShipper
            key={group.key}
            group={group}
            kind={kind}
            lab={lab}
            step={count > 1 ? `${index + 1} of ${count}` : null}
            last={index + 1 >= count}
            leftOut={leftOut}
            onCancel={close}
            onSentOne={() => setSentAny(true)}
            onNext={next}
            onBusy={setBusy}
          />
        ) : (
          <>
            <AskHeader title={`Ask ${askText(kind)}`} leftOut={leftOut} />
            <div className="min-h-0 flex-1 px-6 py-4 text-sm">
              {plan.noShipperLeftOut === 0 ? 'Nothing to ask: the ticked rows are finished.' : 'Nothing to ask.'}
            </div>
            <AskFooter onCancel={close}>
              <Button disabled>Send request</Button>
            </AskFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

interface ShipperProps {
  group: AskGroup
  kind: RequestKind
  lab: string | null
  /** "1 of 2" when the walk has more than one shipper. */
  step: string | null
  last: boolean
  leftOut: string[]
  onCancel: () => void
  onSentOne: () => void
  onNext: () => void
  onBusy: (busy: boolean) => void
}

function AskShipper({ group, kind, lab, step, last, leftOut, onCancel, onSentOne, onNext, onBusy }: ShipperProps) {
  const [rowKeys] = useState(() => group.rows.map((r) => r.rowKey))
  const req = useAskRequest({ lab, kind, rowKeys })
  const { user, profile } = useAuth()
  const myEmail = profile?.email || user?.email || null
  const [warning, setWarning] = useState<string | null>(null)
  const subjectId = useId()
  const { draft } = req

  // The walk keeps the dialog open while this shipper's send is out.
  useEffect(() => { onBusy(req.sending) }, [req.sending, onBusy])

  const locked = !req.loaded || req.sending || req.sent
  const canCopyMe = !!myEmail && !locked && !inList(req.to, myEmail) && !inList(req.cc, myEmail)

  const send = async () => {
    const result = await req.send()
    if (!result) return
    onSentOne()
    // A log that failed is said before moving on; otherwise straight to the next shipper.
    if (result.logError) setWarning(logWarningText(result.logError))
    else onNext()
  }

  const title = `Ask ${group.shipperName} ${askText(kind)}${step ? ` · ${step}` : ''}`
  const chips = draft && (
    <>
      <span className={MUTED_CHIP}>{ordinal(draft.nth)} request</span>
      {draft.nth >= 3 && <span className={URGENT_CHIP}>URGENT</span>}
    </>
  )

  return (
    <>
      <AskHeader title={title} chips={chips} leftOut={leftOut}>
        <ul aria-label="Contracts in this request" className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
          {group.rows.map((r) => <li key={r.rowKey}>{rowLabel(r)}</li>)}
        </ul>
      </AskHeader>

      <div className="flex shrink-0 flex-col gap-2.5 border-b border-border px-6 py-4">
        <div role="group" aria-label="To">
          <RecipientChips label="To" emails={req.to} onChange={req.setTo} disabled={locked} />
        </div>
        <div role="group" aria-label="Cc" className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <RecipientChips label="Cc" emails={req.cc} onChange={req.setCc} disabled={locked} />
          </div>
          <span className="shrink-0 rounded-[var(--radius-badge)] bg-muted px-2 py-1.5 text-xs text-muted-foreground">
            {HOUSE_CC} · always
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor={subjectId} className="shrink-0 px-2 text-xs uppercase opacity-50">Subject</label>
          <Input
            id={subjectId}
            value={req.subject}
            onChange={(e) => req.setSubject(e.target.value)}
            disabled={locked}
            className="h-8 flex-1 rounded-[var(--radius-control)] text-[13px] md:text-[13px]"
          />
          <Segmented value={req.lang} onValueChange={req.setLang} options={LANGS} aria-label="Language" size="sm" disabled={locked} />
        </div>
        {draft?.noTaggedContacts && (
          <p className="rounded-[var(--radius-control)] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/5 dark:text-amber-200">
            {draft.shipperName} has no contact ticked for QC certificates or shipping documents. Add an address, or tick a contact in sys.
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 bg-muted/40 px-6 py-4">
        {req.previewError ? (
          <div role="alert" className="flex items-center gap-3 text-sm">
            <span className="text-red-600 dark:text-red-400">{req.previewError}</span>
            <Button variant="outline" size="sm" onClick={req.retryPreview}>Try again</Button>
          </div>
        ) : draft ? (
          <iframe
            title="Email preview"
            sandbox=""
            srcDoc={frameDoc(draft.html)}
            className={`h-full w-full rounded-[var(--radius-container)] border border-border bg-white transition-opacity ${req.previewing ? 'opacity-60' : ''}`}
          />
        ) : (
          <p className="text-xs text-muted-foreground">Preparing the email…</p>
        )}
      </div>

      <AskFooter
        onCancel={onCancel}
        cancelDisabled={req.sending}
        message={
          req.sendError ? <p role="alert" className="text-xs text-red-600 dark:text-red-400">{req.sendError}</p>
            : warning ? <p role="status" className="text-xs text-muted-foreground">{warning}</p>
              : null
        }
      >
        {warning ? (
          <Button onClick={onNext}>{last ? 'Done' : 'Next shipper'}</Button>
        ) : (
          <>
            <Button variant="outline" disabled={!canCopyMe} onClick={() => myEmail && req.setCc([...req.cc, myEmail])}>
              Copy me
            </Button>
            <Button disabled={!req.canSend} onClick={() => void send()}>
              {draft ? `Send ${ordinal(draft.nth)} request` : 'Send request'}
            </Button>
          </>
        )}
      </AskFooter>
    </>
  )
}

function AskHeader({ title, chips, leftOut, children }: { title: string; chips?: ReactNode; leftOut: string[]; children?: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col gap-1.5 border-b border-border py-4 pl-6 pr-12">
      <div className="flex flex-wrap items-center gap-2.5">
        <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
        {chips}
      </div>
      {children}
      {leftOut.length > 0 && (
        <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          {leftOut.map((line) => <span key={line}>{line}</span>)}
        </p>
      )}
    </div>
  )
}

function AskFooter({ onCancel, cancelDisabled, message, children }: {
  onCancel: () => void; cancelDisabled?: boolean; message?: ReactNode; children: ReactNode
}) {
  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-border px-6 py-3.5">
      {message}
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={cancelDisabled}>Cancel</Button>
        <div className="flex-1" />
        {children}
      </div>
    </div>
  )
}
