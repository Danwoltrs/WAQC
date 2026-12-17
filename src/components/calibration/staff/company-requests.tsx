'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/hooks/use-toast'
import type { CompanyRequest } from '@/lib/calibration/company-requests'
import { staffApi } from './api'
import { ROLE_LABEL } from './session-form-dialog'

/**
 * "Register your company" requests from guests. Staff link each to a client
 * in the register (adding a new one on the clients page first), then invite
 * the contact to the portal from the client's page.
 */
export function CompanyRequests({ sessionId, requests, onChanged }: { sessionId: string; requests: CompanyRequest[]; onChanged: () => Promise<void> }) {
  if (!requests.length) return null
  const pending = requests.filter((r) => r.status === 'pending').length
  return (
    <section className="rounded-lg border bg-card">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">
          Company sign-ups{pending > 0 && <span className="ml-1.5 font-normal text-muted-foreground">{pending} to review</span>}
        </h2>
        <p className="text-xs text-muted-foreground">
          Link each to a client. A new company goes on the{' '}
          <Link href="/clients" target="_blank" className="underline underline-offset-2">clients page</Link> first.
        </p>
      </header>
      <ul className="divide-y">
        {requests.map((r) => <RequestRow key={r.id} sessionId={sessionId} r={r} onChanged={onChanged} />)}
      </ul>
    </section>
  )
}

function RequestRow({ sessionId, r, onChanged }: { sessionId: string; r: CompanyRequest; onChanged: () => Promise<void> }) {
  const { toast } = useToast()
  const [linking, setLinking] = useState(false)
  const [busy, setBusy] = useState(false)

  const decide = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try {
      await staffApi(`/api/calibration/sessions/${sessionId}/company-requests/${r.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      setLinking(false)
      toast({ title: ok })
      await onChanged()
    } catch (e) {
      toast({ title: 'Something went wrong', description: e instanceof Error ? e.message : undefined, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[260px] flex-1 space-y-0.5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-medium">{r.company_name}</span>
            <span className="text-xs text-muted-foreground">{[ROLE_LABEL[r.role], r.country].filter(Boolean).join(' · ')}</span>
            {r.status === 'linked' && <Badge variant="secondary" className="font-normal">Linked</Badge>}
            {r.status === 'declined' && <Badge variant="outline" className="font-normal text-muted-foreground">Declined</Badge>}
          </p>
          <p className="text-sm text-muted-foreground">
            {r.contact_name} · <a href={`mailto:${r.email}`} className="underline-offset-2 hover:underline">{r.email}</a>
            {r.phone && ` · ${r.phone}`}
          </p>
          {r.status === 'linked' && r.company_id && (
            <p className="text-sm">
              Linked to <Link href={`/clients/${r.company_id}`} className="font-medium underline underline-offset-2">{r.linked_name ?? 'the client'}</Link>. Invite {r.contact_name} to the portal from there.
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {r.status === 'pending' ? (
            <>
              <Button size="sm" variant={linking ? 'secondary' : 'outline'} disabled={busy} onClick={() => setLinking((v) => !v)}>Link to client</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => decide({ action: 'decline' }, 'Sign-up declined')}>Decline</Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => decide({ action: 'reopen' }, 'Back to review')}>Undo</Button>
          )}
        </div>
      </div>
      {linking && <ClientSearch initial={r.company_name} disabled={busy} onPick={(c) => decide({ action: 'link', company_id: c.id }, `Linked to ${c.name}`)} />}
    </li>
  )
}

type Hit = { id: string; name: string; legal_name: string }

function ClientSearch({ initial, disabled, onPick }: { initial: string; disabled: boolean; onPick: (c: Hit) => void }) {
  const [q, setQ] = useState(initial)
  const [hits, setHits] = useState<Hit[] | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setHits(null)
      return
    }
    const n = ++seq.current
    const t = setTimeout(async () => {
      try {
        const res = await staffApi<{ companies: Hit[] }>(`/api/calibration/companies?q=${encodeURIComponent(term)}`)
        if (n === seq.current) setHits(res.companies)
      } catch {
        if (n === seq.current) setHits([])
      }
    }, 250)
    return () => clearTimeout(t)
  }, [q])

  return (
    <div className="space-y-1.5 rounded-md border bg-muted/30 p-2">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the clients" aria-label="Search the clients" autoFocus />
      {hits && hits.length === 0 && (
        <p className="px-1 text-xs text-muted-foreground">
          No client by that name. Add it on the <Link href="/clients" target="_blank" className="underline underline-offset-2">clients page</Link>, then search again.
        </p>
      )}
      {hits && hits.length > 0 && (
        <ul className="max-h-56 overflow-y-auto">
          {hits.map((h) => (
            <li key={h.id} className="flex items-center gap-2 rounded-sm px-1 py-1 hover:bg-accent">
              <span className="min-w-0 flex-1 truncate text-sm">
                <span className="font-medium">{h.name}</span>
                {h.legal_name !== h.name && <span className="ml-1.5 text-xs text-muted-foreground">{h.legal_name}</span>}
              </span>
              <Button size="sm" variant="outline" className="h-7" disabled={disabled} onClick={() => onPick(h)}>Link</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
