/** Client helpers for the card scan: which specialty session holds a lot, and
    which lots are on the caller's cupping queue. Both only read. */

export async function findCvaSession(lotId: string): Promise<string | null> {
  let res: Response
  try {
    res = await fetch(`/api/cupping/cva/lot-session?lot=${encodeURIComponent(lotId)}`)
  } catch {
    throw new Error('Could not look up the lot')
  }
  if (res.status === 404) return null
  if (!res.ok) throw new Error('Could not look up the lot')
  const body = await res.json()
  if (typeof body?.session_id !== 'string') throw new Error('Could not look up the lot')
  return body.session_id
}

export async function fetchCuppingQueueIds(): Promise<string[]> {
  const res = await fetch('/api/cupping/my-samples?include_completed=true')
  if (!res.ok) throw new Error('Could not load the cupping queue')
  const body = await res.json()
  return ((body?.samples ?? []) as { id: string }[]).map((s) => s.id)
}
