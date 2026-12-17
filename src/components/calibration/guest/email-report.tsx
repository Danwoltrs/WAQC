'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { isValidEmail } from '@/lib/html'
import { useI18n } from '../i18n-context'
import { ApiError, api, getResultsEmail, setResultsEmail } from './client'

export interface ReportMail {
  email: string
  state: 'idle' | 'sending' | 'sent' | 'error'
  error?: 'invalid' | 'failed'
}

/**
 * The report by email. An address given at join is used once, as soon as the
 * results are out; the phone keeps it, the server never stores it.
 */
export function useReportMail(code: string, token: () => string | null, locale: string, revealed: boolean) {
  const [mail, setMail] = useState<ReportMail | null>(null)
  const auto = useRef(false)

  const send = useCallback(
    async (to: string) => {
      setMail({ email: to, state: 'sending' })
      try {
        await api(`/api/calibrate/${code}/report/email`, { method: 'POST', token: token(), body: JSON.stringify({ email: to, lang: locale }) })
        setResultsEmail(code, to, true)
        setMail({ email: to, state: 'sent' })
      } catch (e) {
        setMail({ email: to, state: 'error', error: e instanceof ApiError && e.code === 'invalid_email' ? 'invalid' : 'failed' })
      }
    },
    [code, token, locale],
  )

  useEffect(() => {
    const saved = getResultsEmail(code)
    if (!saved) return
    if (saved.sent) setMail((m) => m ?? { email: saved.email, state: 'sent' })
    else if (revealed && !auto.current) {
      auto.current = true
      send(saved.email)
    }
  }, [code, revealed, send])

  return { mail, send }
}

export function EmailReport({ mail, onSend }: { mail: ReportMail | null; onSend: (email: string) => void }) {
  const i = useI18n()
  const [email, setEmail] = useState(mail?.email ?? '')
  const [invalid, setInvalid] = useState(false)
  // The address given at join arrives after the first render.
  const filled = useRef(!!mail)
  useEffect(() => {
    if (mail && !filled.current) {
      filled.current = true
      setEmail(mail.email)
    }
  }, [mail])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const to = email.trim()
    if (!isValidEmail(to)) return setInvalid(true)
    setInvalid(false)
    onSend(to)
  }

  const sending = mail?.state === 'sending'
  return (
    <form onSubmit={submit} noValidate className="space-y-1.5">
      <label htmlFor="cal-report-email" className="block text-[13px] font-medium">{i.t('email_report')}</label>
      <div className="flex gap-2">
        <input
          id="cal-report-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={254}
          className="h-11 min-w-0 flex-1 rounded-[12px] border-[0.5px] border-border bg-background px-3.5 text-[16px] outline-none focus:ring-2 focus:ring-[var(--cal-you)]/40"
        />
        <button type="submit" disabled={sending} className="h-11 shrink-0 rounded-full border-[0.5px] border-border bg-card px-5 text-[14px] font-medium disabled:opacity-60">
          {sending ? i.t('sending') : i.t('send')}
        </button>
      </div>
      {(invalid || mail?.error === 'invalid') && <p role="alert" className="text-[13px] text-red-600 dark:text-red-400">{i.t('invalid_email')}</p>}
      {!invalid && mail?.error === 'failed' && <p role="alert" className="text-[13px] text-red-600 dark:text-red-400">{i.t('report_not_sent')}</p>}
      {mail?.state === 'sent' && <p className="text-[13px] text-muted-foreground">{i.t('report_sent', { email: mail.email })}</p>}
    </form>
  )
}
