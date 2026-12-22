import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { CVA_SESSION_TYPE } from '@/lib/cupping-protocol-scope'
import { isLotId } from '@/lib/cupping/card-qr'
import { compareNewness, type CardTableSession } from '@/lib/cupping/card-table'

const admin = createServiceClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

const NO_STORE = { 'Cache-Control': 'no-store' }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE })

/** Read-only: which CVA session (newest, any status) holds this lot and has the
    caller on its roster. A scan never mints a session. */
export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ error: 'Unauthorized' }, 401)

  const lot = request.nextUrl.searchParams.get('lot')
  if (!isLotId(lot)) return json({ error: 'Invalid lot' }, 400)

  const { data, error } = await admin
    .from('cupping_sessions')
    .select('id, sample_ids, cupper_ids, session_date, created_at')
    .eq('session_type', CVA_SESSION_TYPE)
    .contains('sample_ids', [lot])
  if (error) return json({ error: 'Could not read sessions' }, 500)

  const mine = ((data ?? []) as (CardTableSession & { cupper_ids: string[] | null })[])
    .filter((s) => (s.cupper_ids ?? []).includes(user.id))
  if (mine.length === 0) return json({ error: 'Not on a specialty list' }, 404)

  const newest = mine.reduce((best, s) => (compareNewness(s, best) > 0 ? s : best))
  return json({ session_id: newest.id })
}
