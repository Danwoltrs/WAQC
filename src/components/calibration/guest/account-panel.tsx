'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Mail } from 'lucide-react'
import { useI18n } from '../i18n-context'
import { ApiError, allTokens, api } from './client'

export interface AccountPanelProps {
  account: { email: string } | null
  /** Session code when shown inside a cupping: the link brings the guest back to it. */
  code?: string
  onSignedOut?: () => void
  /** Hide the "my cuppings" link (on the history page itself). */
  hideHistoryLink?: boolean
}

/**
 * Optional account: an email and a one-time link, nothing else. Every seat
 * this phone holds goes along with the request, so the cuppings already done
 * here land in the account once the link is opened.
 */
export function AccountPanel({ account, code, onSignedOut, hideHistoryLink }: AccountPanelProps) {
  const i = useI18n()
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)

  if (account) {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cal-ref)]" aria-hidden />
          <div className="min-w-0 text-[14px]">
            <p className="truncate font-medium">{i.t('signed_in_as', { email: account.email })}</p>
            {code && <p className="text-muted-foreground">{i.t('account_linked')}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!hideHistoryLink && (
            <Link href="/calibrate/me" className="inline-flex h-11 items-center rounded-full bg-foreground px-5 text-[14px] font-medium text-background">
              {i.t('my_cuppings')}
            </Link>
          )}
          <button
            type="button"
            onClick={async () => {
              await api('/api/calibrate/account', { method: 'DELETE' }).catch(() => null)
              onSignedOut?.()
            }}
            className="inline-flex h-11 items-center rounded-full border-[0.5px] border-border px-5 text-[14px] font-medium"
          >
            {i.t('sign_out')}
          </button>
        </div>
      </div>
    )
  }

  if (state === 'sent') {
    return (
      <div className="flex items-start gap-2.5">
        <Mail className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cal-you)]" aria-hidden />
        <div className="text-[14px]">
          <p className="font-medium">{i.t('check_email')}</p>
          <p className="text-muted-foreground">{i.t('link_sent', { email })}</p>
        </div>
      </div>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError(i.t('invalid_email'))
      return
    }
    setState('sending')
    setError(null)
    try {
      await api('/api/calibrate/account/request', {
        method: 'POST',
        body: JSON.stringify({ email: value, locale: i.locale, tokens: allTokens(), next: code ? `/calibrate/${code}` : '/calibrate/me' }),
      })
      setState('sent')
    } catch (err) {
      setState('idle')
      setError(err instanceof ApiError && err.code === 'invalid_email' ? i.t('invalid_email') : i.t('error_generic'))
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <div>
        <h3 className="text-[15px] font-semibold">{i.t('account_title')}</h3>
        <p className="text-[13px] text-muted-foreground">{i.t('account_intro')}</p>
      </div>
      <label className="block">
        <span className="sr-only">{i.t('email')}</span>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder={i.t('email')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-12 w-full rounded-[12px] border-[0.5px] border-border bg-background px-3.5 text-[16px] outline-none focus:ring-2 focus:ring-[var(--cal-you)]/40"
        />
      </label>
      {error && <p className="text-[13px] text-red-600 dark:text-red-400" role="alert">{error}</p>}
      <button
        type="submit"
        disabled={state === 'sending'}
        className="h-12 w-full rounded-full bg-foreground text-[15px] font-medium text-background disabled:opacity-60"
      >
        {state === 'sending' ? i.t('sending') : i.t('send_link')}
      </button>
    </form>
  )
}
