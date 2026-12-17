import type { NextRequest } from 'next/server'
import { accountFromRequest } from '@/lib/calibration/account'
import { COMPANY_NAME_MAX, TABLE_COMPANIES_MAX, WOLTHERS_COMPANY, findTableCompany, nextDisplayOrder } from '@/lib/calibration/table-companies'
import { hashToken, newToken } from '@/lib/calibration/tokens'
import { NAME_MAX, type SessionCompany } from '@/lib/calibration/types'
import {
  PARTICIPANT_COLUMNS, acceptsScores, cleanText, db, fail, handle, json, loadCompanies, loadSessionByCode, sanitizeLocale, viewerBehindRequest, toParticipant,
  type Db, type Viewer,
} from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string }> }

const MAX_PARTICIPANTS = 200

/**
 * POST { display_name, session_company_id?, company_name?, locale }: take a
 * seat at the table. Returns the bearer token the phone keeps; only its hash
 * is stored.
 *
 * The company is required: one from the table's list, or a name typed in,
 * which joins the list for the next person. Signed-in Wolthers staff default
 * to Wolthers & Associates and are the reference only when they are cuppers;
 * a portal client defaults to their own company.
 */
export const POST = handle('join', async (request: NextRequest, { params }: Ctx) => {
  const { code } = await params
  const d = db()
  const session = await loadSessionByCode(d, code)
  if (!session) return fail('not_found', 404)
  if (!acceptsScores(session)) return fail(session.status === 'draft' ? 'not_open' : 'closed', 409)

  const body = await request.json().catch(() => null)
  const name = cleanText(body?.display_name, NAME_MAX)
  if (!name) return fail('name_required', 400)

  const [companies, viewer, account] = await Promise.all([loadCompanies(d, session.id), viewerBehindRequest(), accountFromRequest(d, request)])
  const picked = typeof body?.session_company_id === 'string' ? companies.find((c) => c.id === body.session_company_id) : undefined
  const typed = picked ? null : cleanText(body?.company_name, COMPANY_NAME_MAX)
  const companyName = picked?.name ?? typed ?? defaultCompany(viewer)
  if (!companyName) return fail('company_required', 400)

  const { count } = await d.from('calibration_participants').select('id', { count: 'exact', head: true }).eq('session_id', session.id)
  if ((count ?? 0) >= MAX_PARTICIPANTS) return fail('full', 409)

  const listed = picked ?? (await companyAtTable(d, session.id, companies, companyName, viewer))
  const token = newToken()
  const { data, error } = await d
    .from('calibration_participants')
    .insert({
      session_id: session.id,
      display_name: name,
      company_name: listed?.name ?? companyName,
      session_company_id: listed?.id ?? null,
      is_host: viewer?.kind === 'staff' && viewer.cupper,
      profile_id: viewer?.kind === 'staff' ? viewer.userId : null,
      account_id: account?.id ?? null,
      locale: sanitizeLocale(body?.locale, session.default_locale),
      token_hash: hashToken(token),
    })
    .select(PARTICIPANT_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return json({ token, me: toParticipant(data) }, 201)
})

function defaultCompany(viewer: Viewer | null): string | null {
  if (viewer?.kind === 'staff') return WOLTHERS_COMPANY
  if (viewer?.kind === 'portal') return viewer.companies[0]?.name ?? null
  return null
}

/**
 * The list entry for a company typed at join: the one already there under
 * that name, or a new one for the next person. A portal client's own company
 * is linked to the register. When the list is full, or the insert fails, the
 * seat keeps the name without an entry.
 */
async function companyAtTable(d: Db, sessionId: string, companies: SessionCompany[], name: string, viewer: Viewer | null): Promise<SessionCompany | null> {
  const found = findTableCompany(companies, name)
  if (found) return found
  if (companies.length >= TABLE_COMPANIES_MAX) return null
  const registered = viewer?.kind === 'portal' ? findTableCompany(viewer.companies, name) : undefined
  const { data, error } = await d
    .from('calibration_session_companies')
    .insert({ session_id: sessionId, company_id: registered?.id ?? null, name, role: 'other', display_order: nextDisplayOrder(companies) })
    .select('id, company_id, name, role, display_order')
    .single()
  if (error) {
    console.error('[calibration] adding a typed company failed:', error.message)
    return null
  }
  return data as SessionCompany
}
