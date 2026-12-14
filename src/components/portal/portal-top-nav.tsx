'use client'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { withCarried } from '@/lib/portal/portal-fetch'
import type { PortalNavItem } from './portal-nav'

export function PortalTopNav({
  pathname, items, companyId, companyHandle, companies, logoUrl, query = '', onSwitchCompany, onSignOut,
  compact = false, slotRef,
}: {
  pathname: string
  items: PortalNavItem[]
  companyId: string
  /** What links put in ?company=: the fantasy-name handle (falls back to the id). */
  companyHandle?: string
  companies: { id: string; name: string }[]
  logoUrl: string | null
  /** Period and flow-filter params ('period=..&seller=..') that follow the user from tab to tab. */
  query?: string
  onSwitchCompany: (id: string) => void
  onSignOut: () => void
  /** The slim bar: the page has scrolled down. */
  compact?: boolean
  /** Receives the element a page's controls go into while the bar is slim. */
  slotRef?: (el: HTMLElement | null) => void
}) {
  const current = companies.find((c) => c.id === companyId)
  const hrefFor = (href: string) => withCarried(href, companyHandle ?? companyId, query)
  return (
    <header className={cn('border-b border-black/10 bg-white/95 backdrop-blur transition-shadow', compact && 'shadow-[0_6px_16px_-12px_rgba(0,0,0,0.25)]')}>
      <div className={cn('mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-8 transition-[padding]', compact ? 'py-2' : 'py-3.5')}>
        <div className={cn('flex flex-none items-center', compact ? 'gap-5' : 'gap-8')}>
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt={current?.name ?? 'Company'}
              className={cn('object-contain transition-[height]', compact ? 'h-[26px] max-w-[100px]' : 'h-[34px] max-w-[140px]')} />
          ) : (
            <span className="text-[14px] font-semibold text-black">{current?.name}</span>
          )}
          <nav className="hidden items-center gap-1 md:flex">
            {items.map((item) => {
              const active = pathname === item.href
              return (
                <Link
                  key={item.href}
                  href={hrefFor(item.href)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'whitespace-nowrap rounded-[6px] py-[7px] text-[13px] transition-colors',
                    compact ? 'px-2.5' : 'px-3',
                    active ? 'bg-black/[0.04] font-medium text-black' : 'text-black/60 hover:text-black',
                  )}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>
        </div>
        <div className="flex min-w-0 items-center gap-4">
          {/* The page's controls (search, period) while the bar is slim: PortalBarControls. */}
          <div ref={slotRef} data-portal-bar-slot className={cn('min-w-0 items-center gap-2', compact ? 'hidden lg:flex' : 'hidden')} />
          {!compact && companies.length > 1 && (
            <select
              aria-label="Company"
              value={companyId}
              onChange={(e) => onSwitchCompany(e.target.value)}
              className="rounded-[6px] border border-black/10 bg-white px-3 py-1.5 text-[13px] text-black/70"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logos/wolthers-logo-green.svg" alt="Wolthers" className={compact ? 'h-[18px]' : 'h-[22px]'} />
          <span className="h-5 w-px bg-black/10" aria-hidden="true" />
          <button onClick={onSignOut} className="whitespace-nowrap text-[13px] text-black/60 hover:text-black">Sign out</button>
        </div>
      </div>
    </header>
  )
}
