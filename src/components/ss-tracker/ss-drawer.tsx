'use client'

import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { askSendLabel, askStuffingLabel, menuActionsOf, rowChangeError } from '@/lib/ss-tracker/drawer-text'
import type { RowAction } from '@/lib/ss-tracker/row-actions'
import type { NextStep, RequestKind, SsRow } from '@/lib/ss-tracker/types'
import { CloseRowForm, MatchSsForm } from './ss-drawer-forms'
import { DrawerHeader, LogisticsSection, PssSection, RequestsSection, StuffingSection } from './ss-drawer-sections'
import { SsStuffingForm, type StuffingInput } from './ss-stuffing-form'

const DRAWER_WIDTH = 400

export interface SsDrawerProps {
  row: SsRow
  /** The lab view the rows are of (`?lab=` on every change); null for a user with no laboratory. */
  labId: string | null
  /** Brazil's date, 'YYYY-MM-DD': the year a typed dd/mm falls in. */
  today: string
  /** Another lab's view: every action is off. */
  readOnly: boolean
  /** Where the drawer starts: the bottom of the page header. */
  top?: number
  onClose: () => void
  /** The row as it reads after a change, from the server. */
  onRowChange: (row: SsRow) => void
  /** Read every row again: after a failed change (it may have been saved), or one that moved other rows. */
  onReload: () => void
  /** Open the request composer for these rows. */
  onAsk: (kind: RequestKind, rowKeys: string[]) => void
  /** Open another row (another leg of the contract). */
  onOpenRow: (rowKey: string) => void
}

type Panel = 'stuffing' | 'close' | 'match' | null

/**
 * The row drawer (spec §3): 400 px over the right of the table, under the page header. The body scrolls
 * (logistics, PSS, the confirmed stuffing date, the requests); the footer stays pinned with the ask
 * buttons, Type stuffing date and a menu (Close row, Reopen, Match an SS), or the form one of them opened.
 * Every change is one PATCH /api/ss-tracker/row; the server answers with the row as it then reads.
 * Esc closes an open form, else the drawer. The page mounts one drawer per row (keyed by row key).
 */
export function SsDrawer({
  row, labId, today, readOnly, top = 0, onClose, onRowChange, onReload, onAsk, onOpenRow,
}: SsDrawerProps) {
  const [panel, setPanel] = useState<Panel>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  // Focus starts on the close button; the page puts it back on the row when the drawer closes.
  useEffect(() => { closeRef.current?.focus() }, [])

  // Esc: an open menu, select or dialog takes it first (Radix marks the event handled).
  const escape = useRef({ panel, onClose })
  escape.current = { panel, onClose }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (escape.current.panel) setPanel(null)
      else escape.current.onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const locked = readOnly || pending
  const open = (next: Panel) => {
    setError(null)
    setPanel(next)
  }

  /** The row after the change; null once it no longer shows; undefined when the change was refused. */
  const patch = async (action: RowAction): Promise<SsRow | null | undefined> => {
    setPending(true)
    setError(null)
    try {
      const res = await fetch(`/api/ss-tracker/row${labId ? `?lab=${encodeURIComponent(labId)}` : ''}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      })
      const body = await res.json().catch(() => null)
      if (res.ok && body?.ok === true) return (body.row as SsRow | null) ?? null
      setError(rowChangeError(res.status, body))
    } catch {
      setError(rowChangeError(0, null))
    } finally {
      setPending(false)
    }
    // The change may have been saved all the same: read the rows again.
    onReload()
    return undefined
  }

  const change = async (action: RowAction, after?: () => void) => {
    const next = await patch(action)
    if (next === undefined) return
    if (next === null) {
      onReload()
      onClose()
      return
    }
    setPanel(null)
    onRowChange(next)
    after?.()
  }

  const rowKey = row.rowKey
  const saveStuffing = (input: StuffingInput) => void change({ action: 'set_stuffing', rowKey, ...input })
  const setNext = (next: NextStep) => {
    if (next === row.nextStep) return
    // They send: the request to send the SS opens once the step is saved.
    void change({ action: 'set_next', rowKey, next }, next === 'send' ? () => onAsk('send_ss', [rowKey]) : undefined)
  }
  // A matched SS can count on another leg of the contract (the earliest open one): read every row again.
  const matchSs = (ssSampleId: string) => void change({ action: 'match_ss', rowKey, ssSampleId }, onReload)

  const finished = row.finished !== null
  const askSend = !finished && row.nextStep === 'send'
  const menu = menuActionsOf(row)

  return (
    <aside
      aria-label={`Contract ${row.contractLabel}`}
      className="fixed bottom-0 right-0 z-30 flex max-w-full flex-col border-l border-border bg-background text-[12.5px] shadow-[-12px_0_32px_rgba(0,0,0,0.12)]"
      style={{ top, width: DRAWER_WIDTH }}
    >
      <DrawerHeader ref={closeRef} row={row} onClose={onClose} />

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-3.5">
        <LogisticsSection row={row} onOpenRow={onOpenRow} />
        <PssSection row={row} />
        {row.stuffing && (
          <StuffingSection row={{ ...row, stuffing: row.stuffing }} disabled={locked} onEdit={() => open('stuffing')} onNext={setNext} />
        )}
        <RequestsSection row={row} />
      </div>

      <div className="max-h-[60%] shrink-0 overflow-y-auto border-t border-border px-5 py-3">
        {error && <p role="alert" className="mb-2 text-[12px] text-red-600 dark:text-red-400">{error}</p>}
        {panel === 'stuffing' ? (
          <SsStuffingForm initial={row.stuffing} today={today} pending={pending} onSave={saveStuffing} onCancel={() => open(null)} />
        ) : panel === 'close' ? (
          <CloseRowForm pending={pending} onSubmit={(reason) => void change({ action: 'close', rowKey, reason })} onCancel={() => open(null)} />
        ) : panel === 'match' ? (
          <MatchSsForm
            rowKey={rowKey}
            labId={labId}
            clientName={row.clientName}
            pending={pending}
            onSubmit={matchSs}
            onCancel={() => open(null)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {askSend && (
              <Button type="button" size="sm" disabled={locked} onClick={() => onAsk('send_ss', [rowKey])}>
                {askSendLabel(row.nextNth.send_ss)}
              </Button>
            )}
            {!finished && (
              <Button
                type="button"
                size="sm"
                variant={askSend ? 'outline' : 'default'}
                disabled={locked}
                onClick={() => onAsk('stuffing', [rowKey])}
              >
                {askStuffingLabel(row.nextNth.stuffing)}
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => open('stuffing')}>
              Type stuffing date
            </Button>
            {(menu.close || menu.reopen || menu.match) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" size="icon-sm" variant="outline" aria-label="More actions" disabled={locked}>
                    <MoreHorizontal aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" side="top">
                  {menu.close && <DropdownMenuItem disabled={locked} onSelect={() => open('close')}>Close row</DropdownMenuItem>}
                  {menu.match && <DropdownMenuItem disabled={locked} onSelect={() => open('match')}>Match an SS</DropdownMenuItem>}
                  {menu.reopen && (
                    <DropdownMenuItem disabled={locked} onSelect={() => void change({ action: 'reopen', rowKey })}>Reopen</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
