'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { staffApi } from './api'
import { SessionFormDialog, emptySessionForm } from './session-form-dialog'
import type { TripDraft } from '@/lib/calibration/trip-link'

/** A calibration started from a trip visit: the form is filled from the visit, the session keeps the link. */
export function NewFromVisit() {
  const router = useRouter()
  const visit = useSearchParams().get('visit')
  const [draft, setDraft] = useState<TripDraft | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The form closes itself after a create; that must not undo the push to the new session.
  const created = useRef(false)

  useEffect(() => {
    if (!visit) {
      setError('No trip visit was given')
      return
    }
    let live = true
    staffApi<{ draft: TripDraft }>(`/api/calibration/trip-draft?visit=${encodeURIComponent(visit)}`)
      .then((r) => live && setDraft(r.draft))
      .catch((e) => live && setError(e instanceof Error ? e.message : 'Could not load the trip visit'))
    return () => {
      live = false
    }
  }, [visit])

  const initial = useMemo(
    () =>
      draft
        ? { ...emptySessionForm(), title: draft.title, session_date: draft.session_date, location: draft.location, companies: draft.companies }
        : null,
    [draft],
  )

  if (error) {
    return (
      <div className="space-y-3 px-4 py-6 sm:px-6">
        <p className="text-sm text-destructive">{error}</p>
        <Link href="/calibration" className="text-sm underline">Back to calibration</Link>
      </div>
    )
  }
  if (!draft || !initial) return <div className="px-4 py-6 text-sm text-muted-foreground sm:px-6">Loading the trip visit…</div>

  return (
    <SessionFormDialog
      open
      onOpenChange={(o) => {
        if (!o && !created.current) router.push('/calibration')
      }}
      mode="create"
      initial={initial}
      onSubmit={async (v) => {
        const r = await staffApi<{ id: string }>('/api/calibration/sessions', {
          method: 'POST',
          body: JSON.stringify({ ...v, trip_id: draft.trip_id, trip_plan_item_id: draft.trip_plan_item_id }),
        })
        created.current = true
        router.push(`/calibration/${r.id}`)
      }}
    />
  )
}
