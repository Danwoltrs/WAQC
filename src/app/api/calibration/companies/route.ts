import { NextResponse, type NextRequest } from 'next/server'
import { db, handle, json, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

/** GET ?q=: companies from the register for the session's company picker. */
export const GET = handle('search companies', async (request: NextRequest) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const q = (request.nextUrl.searchParams.get('q') ?? '').replace(/[%,()*]/g, ' ').trim().slice(0, 60)
  if (q.length < 2) return json({ companies: [] })
  const { data, error } = await db()
    .from('companies')
    .select('id, name, fantasy_name')
    .or(`name.ilike.%${q}%,fantasy_name.ilike.%${q}%`)
    .order('name')
    .limit(15)
  if (error) throw new Error(error.message)
  return json({
    companies: (data ?? []).map((c: any) => ({ id: c.id, name: c.fantasy_name || c.name, legal_name: c.name })),
  })
})
