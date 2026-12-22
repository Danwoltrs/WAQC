'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatDayMonth } from '@/lib/ss-tracker/dates'
import { CLOSE_REASONS } from '@/lib/ss-tracker/drawer-text'
import type { SsCandidate } from '@/lib/ss-tracker/ss-candidates'

// The two forms of the drawer's menu, shown in its pinned footer: Close row and Match an SS.

const FIELD = 'flex flex-col gap-1 text-[11px] text-muted-foreground'
const OTHER = '__other'
const MAX_REASON = 200

/** Close row: one of the usual reasons, or Other… with the reason typed (1 to 200 characters). */
export function CloseRowForm({ pending, onSubmit, onCancel }: {
  pending: boolean
  onSubmit: (reason: string) => void
  onCancel: () => void
}) {
  const [choice, setChoice] = useState('')
  const [other, setOther] = useState('')
  const isOther = choice === OTHER
  const reason = isOther ? other.trim() : choice
  const valid = reason.length >= 1 && reason.length <= MAX_REASON

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (valid && !pending) onSubmit(reason)
  }

  return (
    <form onSubmit={submit} aria-label="Close the row" className="flex flex-col gap-2">
      <div className={FIELD}>
        <span>Reason</span>
        <Select value={choice} onValueChange={setChoice}>
          <SelectTrigger autoFocus size="sm" aria-label="Reason" className="text-[12.5px] text-foreground">
            <SelectValue placeholder="Pick a reason" />
          </SelectTrigger>
          <SelectContent>
            {CLOSE_REASONS.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
            <SelectItem value={OTHER}>Other…</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {isOther && (
        <Input
          autoFocus
          inputSize="sm"
          aria-label="Other reason"
          placeholder="Why the row is closed"
          maxLength={MAX_REASON}
          value={other}
          onChange={(e) => setOther(e.target.value)}
          className="h-8 text-[12.5px] md:text-[12.5px]"
        />
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="destructive-outline" disabled={!valid || pending}>Close row</Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
    </form>
  )
}

type CandidatesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; candidates: SsCandidate[] }

/**
 * Match an SS: the live SS of the row's client that no PSS claims yet (GET /api/ss-tracker/ss-candidates,
 * named by certificate, container or exporter sample number on the server), one picked, then Match.
 */
export function MatchSsForm({ rowKey, labId, clientName, pending, onSubmit, onCancel }: {
  rowKey: string
  labId: string | null
  clientName: string
  pending: boolean
  onSubmit: (ssSampleId: string) => void
  onCancel: () => void
}) {
  const [state, setState] = useState<CandidatesState>({ status: 'loading' })
  const [picked, setPicked] = useState<string | null>(null)
  const name = useId()

  useEffect(() => {
    let live = true
    const failed = 'Could not load the SS samples'
    const url = `/api/ss-tracker/ss-candidates?rowKey=${encodeURIComponent(rowKey)}${labId ? `&lab=${encodeURIComponent(labId)}` : ''}`
    fetch(url)
      .then(async (res) => {
        const body = await res.json().catch(() => null)
        if (!live) return
        if (!res.ok || !Array.isArray(body?.candidates)) setState({ status: 'error', message: body?.error || failed })
        else setState({ status: 'ready', candidates: body.candidates })
      })
      .catch(() => { if (live) setState({ status: 'error', message: failed }) })
    return () => { live = false }
  }, [rowKey, labId])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (picked && !pending) onSubmit(picked)
  }

  return (
    <form onSubmit={submit} aria-label="Match an SS" className="flex flex-col gap-2">
      <fieldset className="flex min-w-0 flex-col gap-1">
        <legend className="mb-1 text-[11px] text-muted-foreground">SS of {clientName} not matched to a PSS</legend>
        {state.status === 'loading' && <p className="text-muted-foreground">Loading…</p>}
        {state.status === 'error' && <p role="alert" className="text-red-600 dark:text-red-400">{state.message}</p>}
        {state.status === 'ready' && state.candidates.length === 0 && (
          <p className="text-muted-foreground">No unmatched SS of {clientName} here.</p>
        )}
        {state.status === 'ready' && state.candidates.length > 0 && (
          <div className="max-h-48 overflow-y-auto rounded-[var(--radius-control)] border border-border">
            {state.candidates.map(c => (
              <label key={c.id} className="flex cursor-pointer items-center gap-2 border-b border-border/60 px-2.5 py-1.5 last:border-b-0 hover:bg-accent/40">
                <input
                  type="radio"
                  name={name}
                  value={c.id}
                  checked={picked === c.id}
                  onChange={() => setPicked(c.id)}
                  className="accent-[hsl(var(--primary))]"
                />
                <span className="min-w-0 truncate">
                  {c.label}
                  {c.receivedOn && <span className="text-muted-foreground">{` · received ${formatDayMonth(c.receivedOn)}`}</span>}
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={!picked || pending}>Match</Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
    </form>
  )
}
