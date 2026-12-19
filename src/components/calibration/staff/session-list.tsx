'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Users, EyeOff } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { staffApi, type SessionListItem } from './api'
import { SessionFormDialog, emptySessionForm } from './session-form-dialog'
import { StatusBadge } from './status'

export function SessionList() {
  const router = useRouter()
  const [sessions, setSessions] = useState<SessionListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await staffApi<{ sessions: SessionListItem[] }>('/api/calibration/sessions')
      setSessions(r.sessions)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the sessions')
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Calibration</h1>
          <p className="text-muted-foreground">Open cuppings with buyers, roasters and exporters. Guests scan a sample card and cup on their phones, no login.</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="mr-2 h-4 w-4" />
          New session
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {!sessions ? (
        <div className="space-y-2">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-20 w-full" />)}</div>
      ) : sessions.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <p className="font-medium">No calibration sessions yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Create one, add the lots, print the cards and open it when the table is set.</p>
        </div>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {sessions.map((s) => (
            <li key={s.id}>
              <Link href={`/calibration/${s.slug ?? s.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 hover:bg-accent/50">
                <div className="min-w-[240px] flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{s.title}</span>
                    {s.blind && <EyeOff className="h-3.5 w-3.5 text-muted-foreground" aria-label="Blind" />}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {new Date(`${s.session_date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    {s.location && ` · ${s.location}`}
                    {` · ${s.form.name}`}
                  </p>
                </div>
                <div className="flex min-w-[200px] flex-1 flex-wrap gap-1">
                  {s.companies.map((c) => <Badge key={c.name} variant="secondary" className="font-normal">{c.name}</Badge>)}
                </div>
                <div className="flex items-center gap-4 text-sm tabular-nums text-muted-foreground">
                  <span>{s.sample_count} lots</span>
                  <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{s.participant_count}</span>
                  <StatusBadge status={s.status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <SessionFormDialog
        open={creating}
        onOpenChange={setCreating}
        mode="create"
        initial={emptySessionForm()}
        onSubmit={async (v) => {
          const r = await staffApi<{ id: string }>('/api/calibration/sessions', { method: 'POST', body: JSON.stringify(v) })
          router.push(`/calibration/${r.id}`)
        }}
      />
    </div>
  )
}
