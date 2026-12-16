import type { NextRequest } from 'next/server'
import { accountFromRequest } from '@/lib/calibration/account'
import { hashToken, newToken } from '@/lib/calibration/tokens'
import { NAME_MAX } from '@/lib/calibration/types'
import {
  PARTICIPANT_COLUMNS, acceptsScores, cleanText, db, fail, handle, json, loadCompanies, loadSessionByCode, sanitizeLocale, staffBehindRequest, toParticipant,
} from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ code: string }> }

const MAX_PARTICIPANTS = 200

/**
 * POST { display_name, session_company_id?, company_name?, locale }: take a
 * seat at the table. Returns the bearer token the phone keeps; only its hash
 * is stored. A signed-in Wolthers staff member joins as the reference cupper.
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

  const companies = await loadCompanies(d, session.id)
  const picked = typeof body?.session_company_id === 'string' ? companies.find((c) => c.id === body.session_company_id) : undefined
  const companyName = picked?.name ?? cleanText(body?.company_name, 120)

  const { count } = await d.from('calibration_participants').select('id', { count: 'exact', head: true }).eq('session_id', session.id)
  if ((count ?? 0) >= MAX_PARTICIPANTS) return fail('full', 409)

  const [staff, account] = await Promise.all([staffBehindRequest(), accountFromRequest(d, request)])
  const token = newToken()
  const { data, error } = await d
    .from('calibration_participants')
    .insert({
      session_id: session.id,
      display_name: name,
      company_name: staff && !companyName ? 'Wolthers & Associates' : companyName,
      session_company_id: picked?.id ?? null,
      is_host: !!staff,
      profile_id: staff?.userId ?? null,
      account_id: account?.id ?? null,
      locale: sanitizeLocale(body?.locale, session.default_locale),
      token_hash: hashToken(token),
    })
    .select(PARTICIPANT_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return json({ token, me: toParticipant(data) }, 201)
})
