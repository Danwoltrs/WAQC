import { NextResponse, type NextRequest } from 'next/server'
import { db, fail, handle, json, requireStaff } from '@/lib/calibration/server'
import { loadTripDraft } from '@/lib/calibration/trip-link'

export const dynamic = 'force-dynamic'

/** GET ?visit=<trip plan item id>: the session to start from that trip visit. */
export const GET = handle('trip draft', async (request: NextRequest) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const visit = request.nextUrl?.searchParams.get('visit') ?? new URL(request.url).searchParams.get('visit')
  const draft = visit && /^[0-9a-f-]{36}$/i.test(visit) ? await loadTripDraft(db(), visit) : null
  if (!draft) return fail('That trip visit could not be found', 404)
  return json({ draft })
})
