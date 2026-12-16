import { NextResponse, type NextRequest } from 'next/server'
import { buildReport } from '@/lib/calibration/report'
import { buildResults } from '@/lib/calibration/stats'
import {
  db, fail, handle, json, loadCompanies, loadParticipants, loadSamples, loadScores, loadSessionById, requireStaff,
} from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET: the TV report (notes, flavors and defects by name, ranking), staff only, at any status. */
export const GET = handle('calibration report', async (_request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id } = await params
  const d = db()
  const session = await loadSessionById(d, id)
  if (!session) return fail('Not found', 404)
  const [companies, samples, participants, scores] = await Promise.all([
    loadCompanies(d, id), loadSamples(d, id), loadParticipants(d, id), loadScores(d, id),
  ])
  const results = buildResults({
    form: session.form,
    cups: session.cups_per_sample,
    samples: samples.map((s) => ({ id: s.id, position: s.position })),
    participants: participants.map((p) => ({ id: p.id, company: p.company_name, is_host: p.is_host, preference_order: p.preference_order })),
    scores,
  })
  return json({ report: buildReport({ session, companies, samples, participants, scores, results }) })
})
