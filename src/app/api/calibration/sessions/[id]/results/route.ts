import { NextResponse, type NextRequest } from 'next/server'
import { computeResults, db, fail, handle, json, loadSessionById, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET: the full results with names, for the staff presentation. Available at any status. */
export const GET = handle('staff results', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const { results, samples, participants } = await computeResults(d, session)
  return json({
    session,
    results,
    samples,
    participants: participants.map((p) => ({ id: p.id, name: p.display_name, company: p.company_name, is_host: p.is_host })),
  })
})
