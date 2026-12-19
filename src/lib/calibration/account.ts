import { Resend } from 'resend'
import type { NextResponse } from 'next/server'
import { escapeHtml, isValidEmail } from '@/lib/html'
import { t, type Locale } from './i18n'
import { ACCOUNT_COOKIE } from './server'
import { CALIBRATION_FROM, CALIBRATION_REPLY_TO } from './mail-from'
export { accountFromRequest, type Account } from './server'

/**
 * The optional guest account: passwordless. The guest asks for a link, we
 * email a single-use token (30 minutes), the link's page posts it back, and
 * the browser gets a 180-day cookie. Only hashes are stored.
 *
 * Email link scanners (Outlook Safe Links and the like) fetch every link in a
 * message. The link therefore opens a page that posts the token with
 * JavaScript, never a GET that spends it.
 */

export const LINK_TTL_MS = 30 * 60 * 1000
export const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000
export const LINKS_PER_HOUR = 5

/** Lower-cased, trimmed email, or null when it is not one. */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const e = raw.trim().toLowerCase()
  return e.length <= 254 && isValidEmail(e) ? e : null
}

export function setAccountCookie(response: NextResponse, token: string): void {
  response.cookies.set(ACCOUNT_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  })
}

export function clearAccountCookie(response: NextResponse): void {
  response.cookies.set(ACCOUNT_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0 })
}

/** A same-site calibration path to land on after sign-in; anything else becomes the history page. */
export function safeCalibrationNext(raw: unknown): string {
  if (typeof raw !== 'string') return '/calibrate/me'
  return /^\/calibrate(\/[a-z0-9]{6,32})?(\/me)?$/.test(raw) ? raw : '/calibrate/me'
}

export async function sendSignInEmail(args: { to: string; link: string; locale: Locale }): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY) return { ok: false, error: 'Email is not configured' }
  const { to, link, locale } = args
  const title = t(locale, 'account_title')
  const intro = t(locale, 'account_intro')
  const button = t(locale, 'open')
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #151618;">
      <p style="color:#556b2f; font-size:12px; letter-spacing:0.08em; text-transform:uppercase; margin:0 0 8px;">${escapeHtml(t(locale, 'brand'))} · ${escapeHtml(t(locale, 'calibration'))}</p>
      <h2 style="margin:0 0 12px; font-size:20px;">${escapeHtml(title)}</h2>
      <p style="font-size:14px; line-height:1.5;">${escapeHtml(intro)}</p>
      <p style="margin:24px 0;"><a href="${escapeHtml(link)}" style="background:#556b2f; color:#fff; padding:12px 20px; border-radius:8px; text-decoration:none; font-weight:600;">${escapeHtml(button)}</a></p>
      <p style="font-size:12px; color:#777;">${escapeHtml(link)}</p>
    </div>`
  try {
    const resend = new Resend(process.env.RESEND_API_KEY)
    const { error } = await resend.emails.send({
      from: CALIBRATION_FROM,
      replyTo: CALIBRATION_REPLY_TO,
      to: [to],
      subject: `${t(locale, 'calibration')}: ${title}`,
      html,
    })
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'send failed' }
  }
}
