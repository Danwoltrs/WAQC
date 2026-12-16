import type { NextRequest } from 'next/server'
import { LINKS_PER_HOUR, LINK_TTL_MS, normalizeEmail, safeCalibrationNext, sendSignInEmail } from '@/lib/calibration/account'
import { bearerToken, hashToken, newToken } from '@/lib/calibration/tokens'
import { db, fail, handle, json, sanitizeLocale, siteOrigin } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

/**
 * POST { email, locale, tokens?: string[], next? }: email a sign-in link. The
 * guest tokens this phone holds name the cuppings to attach to the account;
 * they are attached only once the link is opened (the email is proven).
 * Always answers 200 for a well-formed email, so the form cannot be used to
 * learn who has an account.
 */
export const POST = handle('request link', async (request: NextRequest) => {
  const body = await request.json().catch(() => null)
  const email = normalizeEmail(body?.email)
  if (!email) return fail('invalid_email', 400)
  const locale = sanitizeLocale(body?.locale)
  const d = db()

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await d
    .from('calibration_account_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('email', email)
    .eq('kind', 'link')
    .gte('created_at', since)
  if ((count ?? 0) >= LINKS_PER_HOUR) return fail('too_many', 429)

  const guestTokens: string[] = Array.isArray(body?.tokens)
    ? body.tokens.slice(0, 50).map((t: unknown) => (typeof t === 'string' ? bearerToken(`Bearer ${t}`) : null)).filter(Boolean)
    : []
  let pending: string[] = []
  if (guestTokens.length) {
    const { data } = await d.from('calibration_participants').select('id').in('token_hash', guestTokens.map(hashToken))
    pending = (data ?? []).map((r: any) => r.id)
  }

  const token = newToken()
  const { error } = await d.from('calibration_account_tokens').insert({
    email,
    kind: 'link',
    token_hash: hashToken(token),
    pending_participant_ids: pending,
    locale,
    next_path: safeCalibrationNext(body?.next),
    expires_at: new Date(Date.now() + LINK_TTL_MS).toISOString(),
  })
  if (error) throw new Error(error.message)

  const link = `${siteOrigin(request)}/calibrate/verify#${token}`
  const sent = await sendSignInEmail({ to: email, link, locale })
  if (!sent.ok) {
    console.error('[calibration] sign-in email failed:', sent.error)
    return fail('email_failed', 502)
  }
  return json({ ok: true })
})
