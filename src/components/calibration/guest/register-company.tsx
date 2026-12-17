'use client'

import { useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { isValidEmail } from '@/lib/html'
import { COMPANY_ROLES, type CompanyRole } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'
import { ApiError, api } from './client'

export interface RegisterPrefill {
  company: string
  name: string
  email: string
}

/**
 * "Register your company": the company's details for the Wolthers team, who
 * add it to the register and can open the client portal for the contact.
 */
export function RegisterCompanyDialog({ open, onOpenChange, code, token, prefill }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  code: string
  token: () => string | null
  prefill: RegisterPrefill
}) {
  const i = useI18n()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bottom-0 top-auto max-h-[92dvh] w-full max-w-none translate-y-0 overflow-y-auto rounded-b-none rounded-t-[20px] p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:bottom-auto sm:top-[50%] sm:w-[95vw] sm:max-w-md sm:translate-y-[-50%] sm:rounded-[20px]">
        <DialogTitle className="text-[16px] font-semibold">{i.t('register_company')}</DialogTitle>
        <DialogDescription className="text-[13px] text-muted-foreground">{i.t('register_intro')}</DialogDescription>
        {/* Remounted on every open: a fresh form each time. */}
        {open && <RegisterForm code={code} token={token} prefill={prefill} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function RegisterForm({ code, token, prefill, onDone }: { code: string; token: () => string | null; prefill: RegisterPrefill; onDone: () => void }) {
  const i = useI18n()
  const [v, setV] = useState({ company_name: prefill.company, country: '', role: 'buyer' as CompanyRole, contact_name: prefill.name, email: prefill.email, phone: '' })
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => {
    setV((cur) => ({ ...cur, [k]: value }))
    setError(null)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!v.company_name.trim()) return setError(i.t('company_required'))
    if (!v.contact_name.trim()) return setError(i.t('name_required'))
    if (!isValidEmail(v.email.trim())) return setError(i.t('invalid_email'))
    setBusy(true)
    setError(null)
    try {
      await api(`/api/calibrate/${code}/company-request`, { method: 'POST', token: token(), body: JSON.stringify({ ...v, email: v.email.trim() }) })
      setSent(true)
    } catch (err) {
      const c = err instanceof ApiError ? err.code : ''
      setError(c === 'invalid_email' ? i.t('invalid_email') : c === 'company_required' ? i.t('company_required') : c === 'name_required' ? i.t('name_required') : i.t('error_generic'))
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className="space-y-4 pt-2">
        <p className="text-[14px]">{i.t('request_sent')}</p>
        <button type="button" onClick={onDone} className="h-11 w-full rounded-full bg-foreground text-[15px] font-medium text-background">{i.t('done')}</button>
      </div>
    )
  }

  const field = 'h-11 w-full rounded-[12px] border-[0.5px] border-border bg-background px-3.5 text-[16px] outline-none focus:ring-2 focus:ring-[var(--cal-you)]/40'
  const label = 'text-[13px] font-medium'
  return (
    <form onSubmit={submit} noValidate className="space-y-3 pt-1">
      <label className="block space-y-1">
        <span className={label}>{i.t('company_name')}</span>
        <input autoComplete="organization" value={v.company_name} onChange={(e) => set('company_name', e.target.value)} maxLength={120} className={field} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className={label}>{i.t('country')}</span>
          <input autoComplete="country-name" value={v.country} onChange={(e) => set('country', e.target.value)} maxLength={60} className={field} />
        </label>
        <label className="block space-y-1">
          <span className={label}>{i.t('company_does')}</span>
          <select value={v.role} onChange={(e) => set('role', e.target.value as CompanyRole)} className={cn(field, 'appearance-none')}>
            {COMPANY_ROLES.map((r) => <option key={r} value={r}>{i.role(r)}</option>)}
          </select>
        </label>
      </div>
      <label className="block space-y-1">
        <span className={label}>{i.t('your_name')}</span>
        <input autoComplete="name" value={v.contact_name} onChange={(e) => set('contact_name', e.target.value)} maxLength={80} className={field} />
      </label>
      <label className="block space-y-1">
        <span className={label}>{i.t('email')}</span>
        <input type="email" inputMode="email" autoComplete="email" value={v.email} onChange={(e) => set('email', e.target.value)} maxLength={254} className={field} />
      </label>
      <label className="block space-y-1">
        <span className={label}>{i.t('phone_optional')}</span>
        <input type="tel" inputMode="tel" autoComplete="tel" value={v.phone} onChange={(e) => set('phone', e.target.value)} maxLength={40} className={field} />
      </label>
      {error && <p role="alert" className="text-[13px] text-red-600 dark:text-red-400">{error}</p>}
      <button type="submit" disabled={busy} className="h-11 w-full rounded-full bg-foreground text-[15px] font-medium text-background disabled:opacity-60">
        {busy ? i.t('sending') : i.t('send')}
      </button>
    </form>
  )
}
