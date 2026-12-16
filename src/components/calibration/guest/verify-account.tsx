'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CalibrationI18nProvider, makeI18n } from '../i18n-context'
import { ApiError, allTokens, api } from './client'
import { Brand, LanguageSelect, Notice, useGuestLocale } from './shell'

/**
 * Opens the emailed sign-in link. The token travels in the URL fragment,
 * so it is read here and posted once; the fragment is wiped right away.
 */
export function VerifyAccount() {
  const [locale, setLocale] = useGuestLocale()
  const i = makeI18n(locale)
  const [state, setState] = useState<'working' | 'expired' | 'error'>('working')
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const token = decodeURIComponent(window.location.hash.replace(/^#/, ''))
    window.history.replaceState(null, '', window.location.pathname)
    if (!token) {
      setState('expired')
      return
    }
    ;(async () => {
      try {
        const res = await api<{ ok: true; next: string }>('/api/calibrate/account/verify', { method: 'POST', body: JSON.stringify({ token }) })
        // any other cuppings on this phone go to the same account
        const tokens = allTokens()
        if (tokens.length) await api('/api/calibrate/account', { method: 'POST', body: JSON.stringify({ tokens }) }).catch(() => null)
        window.location.replace(res.next.startsWith('/calibrate') ? res.next : '/calibrate/me')
      } catch (e) {
        setState(e instanceof ApiError && e.status === 400 ? 'expired' : 'error')
      }
    })()
  }, [])

  return (
    <CalibrationI18nProvider locale={locale}>
      <div className="min-h-dvh bg-background px-4 pt-[max(12px,env(safe-area-inset-top))] text-foreground">
        <header className="mx-auto flex max-w-[560px] items-center justify-between py-2">
          <Brand />
          <LanguageSelect value={locale} onChange={setLocale} />
        </header>
        {state === 'working' ? (
          <p className="mt-16 text-center text-[14px] text-muted-foreground">{i.t('loading')}</p>
        ) : (
          <Notice
            body={state === 'expired' ? i.t('link_expired') : i.t('error_generic')}
            action={
              <Link href="/calibrate/me" className="inline-flex h-11 items-center rounded-full bg-foreground px-5 text-[14px] font-medium text-background">
                {i.t('my_cuppings')}
              </Link>
            }
          />
        )}
      </div>
    </CalibrationI18nProvider>
  )
}
