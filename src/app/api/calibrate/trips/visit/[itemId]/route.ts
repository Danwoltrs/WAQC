import type { NextRequest } from 'next/server'
import { db, fail, handle, json, siteOrigin } from '@/lib/calibration/server'
import { loadTripVisitCalibrations } from '@/lib/calibration/trip-visit'
import { secretMatches, tripsSecret } from '@/lib/calibration/trips-secret'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ itemId: string }> }

/**
 * GET ?view=staff|guest: a visit's calibrations for the trips card. Server to
 * server only: the trips app sends the shared secret in `x-trips-secret`
 * after its own access check. Blind sessions show no lots before the reveal.
 */
export const GET = handle('trips visit calibrations', async (request: NextRequest, { params }: Ctx) => {
  const secret = tripsSecret()
  if (!secret) return fail('Not set up', 503)
  if (!secretMatches(request.headers.get('x-trips-secret'), secret)) return fail('Unauthorized', 401)
  const { itemId } = await params
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return json({ calibrations: [] })
  const view = new URL(request.url).searchParams.get('view') === 'staff' ? 'staff' : 'guest'
  return json({ calibrations: await loadTripVisitCalibrations(db(), itemId, view, siteOrigin(request)) })
})
