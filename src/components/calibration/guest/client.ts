'use client'

import { isLocale, type Locale } from '@/lib/calibration/i18n'

/**
 * The phone's side of a guest seat: the bearer token per session code, kept
 * in localStorage (never sent anywhere but our own API), and the language.
 */

const TOKEN_PREFIX = 'wq_cal_token:'
const LOCALE_KEY = 'wq_cal_locale'

function store(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function getToken(code: string): string | null {
  return store()?.getItem(TOKEN_PREFIX + code) ?? null
}

export function setToken(code: string, token: string): void {
  store()?.setItem(TOKEN_PREFIX + code, token)
}

export function clearToken(code: string): void {
  store()?.removeItem(TOKEN_PREFIX + code)
}

/** Every guest token this phone holds, to attach its cuppings to an account. */
export function allTokens(): string[] {
  const s = store()
  if (!s) return []
  const out: string[] = []
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i)
    if (k?.startsWith(TOKEN_PREFIX)) {
      const v = s.getItem(k)
      if (v) out.push(v)
    }
  }
  return out
}

/**
 * The address a guest gave for the results, per session: kept on this phone
 * only, never stored by the server. `sent` once the report went out.
 */
const MAIL_PREFIX = 'wq_cal_mail:'

export function getResultsEmail(code: string): { email: string; sent: boolean } | null {
  try {
    const v = JSON.parse(store()?.getItem(MAIL_PREFIX + code) ?? 'null')
    return v && typeof v.email === 'string' ? { email: v.email, sent: v.sent === true } : null
  } catch {
    return null
  }
}

export function setResultsEmail(code: string, email: string, sent = false): void {
  store()?.setItem(MAIL_PREFIX + code, JSON.stringify({ email, sent }))
}

export function savedLocale(): Locale | null {
  const v = store()?.getItem(LOCALE_KEY)
  return isLocale(v) ? v : null
}

export function saveLocale(locale: Locale): void {
  store()?.setItem(LOCALE_KEY, locale)
}

/**
 * The language the cupper picked on this phone, else the session's default,
 * which is English unless the host set another. The phone's own language is
 * not used: the pages open in English until the cupper picks one.
 */
export function initialLocale(fallback: Locale = 'en'): Locale {
  return savedLocale() ?? fallback
}

/**
 * Who cupped on this phone last time, to fill in the next join form: kept on
 * the phone only. With it, a guest without an account is offered their seat
 * back when they join a table they already sat at from another device.
 */
const GUEST_KEY = 'wq_cal_guest'

export function rememberedGuest(): { name: string; company: string } | null {
  try {
    const v = JSON.parse(store()?.getItem(GUEST_KEY) ?? 'null')
    return v && typeof v.name === 'string' && typeof v.company === 'string' ? { name: v.name, company: v.company } : null
  } catch {
    return null
  }
}

export function rememberGuest(name: string, company: string): void {
  store()?.setItem(GUEST_KEY, JSON.stringify({ name, company }))
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, public data: Record<string, unknown> = {}) {
    super(code)
  }
}

/** fetch + JSON for the guest API, with the seat's token when there is one. */
export async function api<T>(path: string, init: RequestInit & { token?: string | null } = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.token) headers.set('Authorization', `Bearer ${init.token}`)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin', cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, typeof data?.error === 'string' ? data.error : 'error', data && typeof data === 'object' ? data : {})
  return data as T
}
