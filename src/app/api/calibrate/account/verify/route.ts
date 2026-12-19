import type { NextRequest } from 'next/server'
import { SESSION_TTL_MS, setAccountCookie } from '@/lib/calibration/account'
import { hashToken, newToken } from '@/lib/calibration/tokens'
import { db, fail, handle, json } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

/**
 * POST { token }: spend an emailed link. Creates the account on first use,
 * attaches the cuppings the phone named when it asked for the link and every
 * one whose report was emailed to this address (the link proves it is
 * theirs), and signs this browser in with a cookie.
 */
export const POST = handle('verify link', async (request: NextRequest) => {
  const body = await request.json().catch(() => null)
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (token.length < 20 || token.length > 200) return fail('link_expired', 400)
  const d = db()

  // Spend the link atomically: only the request that flips used_at wins.
  const now = new Date().toISOString()
  const { data: link, error } = await d
    .from('calibration_account_tokens')
    .update({ used_at: now })
    .eq('token_hash', hashToken(token))
    .eq('kind', 'link')
    .is('used_at', null)
    .gt('expires_at', now)
    .select('id, email, pending_participant_ids, locale, next_path')
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!link) return fail('link_expired', 400)

  const { data: account, error: accErr } = await d
    .from('calibration_accounts')
    .upsert({ email: link.email, locale: link.locale ?? 'en', last_login_at: now }, { onConflict: 'email' })
    .select('id, email')
    .single()
  if (accErr) throw new Error(accErr.message)

  const pending: string[] = link.pending_participant_ids ?? []
  if (pending.length) {
    const { error: e } = await d.from('calibration_participants').update({ account_id: account.id }).in('id', pending).is('account_id', null)
    if (e) throw new Error(e.message)
  }
  // Before migration 20261224000000 there is no report_email to match.
  const { error: byEmail } = await d.from('calibration_participants').update({ account_id: account.id }).eq('report_email', account.email).is('account_id', null)
  if (byEmail && !/report_email/.test(byEmail.message)) throw new Error(byEmail.message)

  const sessionToken = newToken()
  const { error: sErr } = await d.from('calibration_account_tokens').insert({
    account_id: account.id,
    email: account.email,
    kind: 'session',
    token_hash: hashToken(sessionToken),
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  })
  if (sErr) throw new Error(sErr.message)

  const response = json({ ok: true, email: account.email, next: link.next_path ?? '/calibrate/me' })
  setAccountCookie(response, sessionToken)
  return response
})
