'use client'

import { useId, useState } from 'react'
import { COMPANY_NAME_MAX, companyKey, findTableCompany } from '@/lib/calibration/table-companies'
import type { CompanyRole } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'

/** At most this many suggestions under the field. */
const SHOWN = 6

interface TableCompany {
  id: string
  name: string
  role: CompanyRole
}

/**
 * One field for the company: type it, or tap one of the session's companies
 * as it comes up. A name not on the list is fine; it joins the list for the
 * next person.
 */
export function CompanyField({ companies, value, onChange, className }: {
  companies: readonly TableCompany[]
  value: string
  onChange: (v: string) => void
  /** The input's look, shared with the other join fields. */
  className: string
}) {
  const i = useI18n()
  const id = useId()
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(-1)
  // Only a name the person typed gets the "not on the list" note, not one filled in for them
  const [typed, setTyped] = useState(false)

  const key = companyKey(value)
  const exact = key ? findTableCompany(companies, value) : undefined
  const matches = exact ? [] : companies.filter((c) => !key || companyKey(c.name).includes(key)).slice(0, SHOWN)
  const open = focused && matches.length > 0
  const isNew = typed && !!key && !exact && !open

  const pick = (c: TableCompany) => {
    onChange(c.name)
    setActive(-1)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((a) => (a + step + matches.length) % matches.length)
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      pick(matches[active])
    } else if (e.key === 'Escape') {
      setFocused(false)
    }
  }

  return (
    <div className="relative space-y-1.5">
      <label htmlFor={`${id}-in`} className="block text-[13px] font-medium">{i.t('company')}</label>
      <input
        id={`${id}-in`}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-o${active}` : undefined}
        autoComplete="organization"
        value={value}
        placeholder={i.t('company_placeholder')}
        maxLength={COMPANY_NAME_MAX}
        onChange={(e) => { onChange(e.target.value); setActive(-1); setFocused(true); setTyped(true) }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        className={className}
      />
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={i.t('company')} className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-[12px] border-[0.5px] border-border bg-popover py-1 text-popover-foreground shadow-lg">
          {matches.map((c, k) => (
            <li
              key={c.id}
              id={`${id}-o${k}`}
              role="option"
              aria-selected={k === active}
              // Keep the field focused so the tap lands before the list closes
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(c)}
              className={cn('flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-3.5 text-[15px] hover:bg-muted', k === active && 'bg-muted')}
            >
              <span className="min-w-0 truncate">{c.name}</span>
              {c.role !== 'other' && <span className="shrink-0 text-[12px] text-muted-foreground">{i.role(c.role)}</span>}
            </li>
          ))}
        </ul>
      )}
      {isNew && companies.length > 0 && <p className="text-[12px] text-muted-foreground">{i.t('new_company_hint')}</p>}
    </div>
  )
}
