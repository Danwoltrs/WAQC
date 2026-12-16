'use client'

import { detectLocale, isLocale, type Locale } from '@/lib/calibration/i18n'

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

export function savedLocale(): Locale | null {
  const v = store()?.getItem(LOCALE_KEY)
  return isLocale(v) ? v : null
}

export function saveLocale(locale: Locale): void {
  store()?.setItem(LOCALE_KEY, locale)
}

/** The saved language, else the browser's, else the session's default. */
export function initialLocale(fallback: Locale = 'en'): Locale {
  const saved = savedLocale()
  if (saved) return saved
  if (typeof navigator === 'undefined') return fallback
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language]
  const detected = detectLocale(langs, 'en')
  return detected === 'en' && fallback !== 'en' && !langs.some((l) => l?.toLowerCase().startsWith('en')) ? fallback : detected
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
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
  if (!res.ok) throw new ApiError(res.status, typeof data?.error === 'string' ? data.error : 'error')
  return data as T
}
