import { NextResponse, type NextRequest } from 'next/server'
import { REQUEST_COLUMNS, toCompanyRequest } from '@/lib/calibration/company-requests'
import { db, fail, handle, json, loadCompanies, requireStaff } from '@/lib/calibration/server'
import { findTableCompany } from '@/lib/calibration/table-companies'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string; requestId: string }> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * PATCH { action: 'link', company_id } | { action: 'decline' } | { action: 'reopen' }.
 * Linking ties the request to a client in the register, and the company on
 * the table's list (the one the cupper joined with, else the one by that
 * name) to the same client.
 */
export const PATCH = handle('company request decision', async (request: NextRequest, { params }: Ctx) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { id, requestId } = await params
  if (!UUID.test(requestId)) return fail('Not found', 404)
  const d = db()
  const { data: row, error } = await d
    .from('calibration_company_requests')
    .select('id, participant_id, company_name')
    .eq('id', requestId)
    .eq('session_id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!row) return fail('Not found', 404)

  const body = await request.json().catch(() => null)
  const decided = { decided_by: staff.userId, decided_at: new Date().toISOString() }
  let update: Record<string, unknown>
  if (body?.action === 'decline') update = { status: 'declined', company_id: null, ...decided }
  else if (body?.action === 'reopen') update = { status: 'pending', company_id: null, decided_by: null, decided_at: null }
  else if (body?.action === 'link') {
    const companyId = typeof body.company_id === 'string' && UUID.test(body.company_id) ? body.company_id : null
    if (!companyId) return fail('Choose a client', 400)
    const { data: company, error: companyError } = await d.from('companies').select('id').eq('id', companyId).maybeSingle()
    if (companyError) throw new Error(companyError.message)
    if (!company) return fail('Client not found', 404)
    update = { status: 'linked', company_id: companyId, ...decided }
    await linkTableCompany(d, id, row, companyId)
  } else return fail('Invalid action', 400)

  const { data, error: updateError } = await d.from('calibration_company_requests').update(update).eq('id', requestId).select(REQUEST_COLUMNS).single()
  if (updateError) throw new Error(updateError.message)
  return json({ request: toCompanyRequest(data) })
})

async function linkTableCompany(d: ReturnType<typeof db>, sessionId: string, row: { participant_id: string | null; company_name: string }, companyId: string) {
  const companies = await loadCompanies(d, sessionId)
  let joinedWith: string | null = null
  if (row.participant_id) {
    const { data } = await d.from('calibration_participants').select('session_company_id').eq('id', row.participant_id).maybeSingle()
    joinedWith = data?.session_company_id ?? null
  }
  const entry = companies.find((c) => c.id === joinedWith) ?? findTableCompany(companies, row.company_name)
  if (!entry || entry.company_id) return
  const { error } = await d.from('calibration_session_companies').update({ company_id: companyId }).eq('id', entry.id)
  if (error) console.error('[calibration] linking the table company failed:', error.message)
}
