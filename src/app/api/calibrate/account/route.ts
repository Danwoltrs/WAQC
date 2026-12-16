import type { NextRequest } from 'next/server'
import { accountFromRequest, clearAccountCookie } from '@/lib/calibration/account'
import { isComplete } from '@/lib/calibration/forms'
import { mean } from '@/lib/calibration/stats'
import { bearerToken, hashToken } from '@/lib/calibration/tokens'
import { db, handle, json, toScore, toSession } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

/** GET: the signed-in guest's cuppings, newest first. { account: null } when not signed in. */
export const GET = handle('account history', async (request: NextRequest) => {
  const d = db()
  const account = await accountFromRequest(d, request)
  if (!account) return json({ account: null, sessions: [] })

  const { data: parts, error } = await d
    .from('calibration_participants')
    .select('id, session_id, display_name, company_name, joined_at, calibration_sessions!inner(id, code, title, session_date, location, status, blind, cups_per_sample, cup_layout, form, show_grading, share_results, default_locale, notes, created_at, opened_at, revealed_at, closed_at, deleted_at)')
    .eq('account_id', account.id)
    .is('removed_at', null)
    .is('calibration_sessions.deleted_at', null)
    .order('joined_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)

  const ids = (parts ?? []).map((p: any) => p.id)
  const sessionIds = [...new Set((parts ?? []).map((p: any) => p.session_id))]
  const [{ data: scores }, { data: counts }] = await Promise.all([
    ids.length ? d.from('calibration_scores').select('sample_id, participant_id, attributes, total, cup_defects, descriptors, notes, updated_at').in('participant_id', ids) : Promise.resolve({ data: [] as any[] }),
    sessionIds.length ? d.from('calibration_samples').select('session_id').in('session_id', sessionIds) : Promise.resolve({ data: [] as any[] }),
  ])
  const lotCount = new Map<string, number>()
  for (const r of counts ?? []) lotCount.set(r.session_id, (lotCount.get(r.session_id) ?? 0) + 1)

  const sessions = (parts ?? []).map((p: any) => {
    const s = toSession(p.calibration_sessions)
    const mine = (scores ?? []).filter((r: any) => r.participant_id === p.id).map(toScore)
    const totals = mine.map((r) => r.total).filter((x): x is number => typeof x === 'number')
    return s && {
      code: s.code,
      title: s.title,
      session_date: s.session_date,
      location: s.location,
      status: s.status,
      company_name: p.company_name,
      samples: lotCount.get(s.id) ?? 0,
      complete: mine.filter((r) => isComplete(s.form, r.attributes)).length,
      my_average: mean(totals),
    }
  }).filter(Boolean)

  return json({ account: { email: account.email }, sessions })
})

/** DELETE: sign this browser out. */
export const DELETE = handle('sign out', async (request: NextRequest) => {
  const d = db()
  const account = await accountFromRequest(d, request)
  if (account) await d.from('calibration_account_tokens').update({ used_at: new Date().toISOString() }).eq('id', account.token_id)
  const response = json({ ok: true })
  clearAccountCookie(response)
  return response
})

/**
 * POST { tokens: string[] }: attach the cuppings this phone holds to the
 * signed-in account (a guest who signed in after cupping, on the same phone).
 */
export const POST = handle('attach cuppings', async (request: NextRequest) => {
  const d = db()
  const account = await accountFromRequest(d, request)
  if (!account) return json({ attached: 0 }, 401)
  const body = await request.json().catch(() => null)
  const tokens: string[] = Array.isArray(body?.tokens)
    ? body.tokens.slice(0, 50).map((t: unknown) => (typeof t === 'string' ? bearerToken(`Bearer ${t}`) : null)).filter(Boolean)
    : []
  if (!tokens.length) return json({ attached: 0 })
  const { data, error } = await d
    .from('calibration_participants')
    .update({ account_id: account.id })
    .in('token_hash', tokens.map(hashToken))
    .is('account_id', null)
    .select('id')
  if (error) throw new Error(error.message)
  return json({ attached: data?.length ?? 0 })
})
