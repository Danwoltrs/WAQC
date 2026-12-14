'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { portalFetch, withCompany } from '@/lib/portal/portal-fetch'
import type { PortalCompany, PortalMe } from '@/lib/portal/portal-me'
import { PORTAL_ACCESS_HQ_ONLY } from '@/lib/auth/lab-scope'
import { PortalTopNav } from './portal-top-nav'
import { companyHandle } from '@/lib/portal/company-handle'
import { usePortalFilters } from '@/lib/portal/use-portal-filters'
import { firstVisibleHref, visibleNav } from './portal-nav'
import { PortalProvider } from './portal-context'
import { usePortalLightBody } from './use-portal-light-body'
import { usePortalBar } from './portal-bar'

/** The portal is light-only: undo the app theme's `dark` class while it is open. */
function useForceLightTheme() {
  useEffect(() => {
    const root = document.documentElement
    const hadDark = root.classList.contains('dark')
    const hadLight = root.classList.contains('light')
    root.classList.remove('dark')
    root.classList.add('light')
    return () => {
      if (!hadLight) root.classList.remove('light')
      if (hadDark) {
        root.classList.remove('light')
        root.classList.add('dark')
      }
    }
  }, [])
}

/**
 * The company the address asks for: by its fantasy-name handle, by its id (an
 * old link), or by its name as typed ('Swiss Water').
 */
export function findRequestedCompany(me: PortalMe, requested: string | null): PortalCompany | undefined {
  const wanted = requested?.trim().toLowerCase() ?? ''
  if (!wanted) return undefined
  const asHandle = companyHandle(requested)
  return me.companies.find((c) => c.id.toLowerCase() === wanted || c.handle === wanted || (!!asHandle && c.handle === asHandle))
}

export function PortalShell({ children }: { children: React.ReactNode }) {
  useForceLightTheme()
  usePortalLightBody()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const requested = searchParams.get('company')
  const { linkQuery } = usePortalFilters()
  const [me, setMe] = useState<PortalMe | null>(null)
  const [error, setError] = useState<string | null>(null)
  const bar = usePortalBar()
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    // Already loaded for this company (say the address just went from its id to its name): no new call.
    if (me && (!requested || findRequestedCompany(me, requested))) return
    let active = true
    ;(async () => {
      const res = await fetch(withCompany('/api/portal/me', requested))
      if (!active) return
      if (res.status === 401) { router.replace('/'); return }
      if (res.status === 403) {
        // Staff of a confined laboratory opening a client's portal: say why, in place.
        const body = await res.json().catch(() => null)
        if (body?.error === PORTAL_ACCESS_HQ_ONLY) { setError(PORTAL_ACCESS_HQ_ONLY); return }
        router.replace('/auth/no-access')
        return
      }
      if (res.status === 400 || res.status === 404) {
        // The server's own text, e.g. a staff member who opened /portal without a client.
        const body = await res.json().catch(() => null)
        setError(typeof body?.error === 'string' ? body.error : 'The portal could not load. Please refresh the page.')
        return
      }
      if (!res.ok) { setError('The portal could not load. Please refresh the page.'); return }
      setMe(await res.json())
    })().catch(() => {
      if (active) setError('The portal could not load. Please refresh the page.')
    })
    return () => { active = false }
  }, [requested, router, me])

  // The address names the company by its fantasy name (its handle); an old link may still carry its id.
  const company = useMemo(
    () => (me ? findRequestedCompany(me, requested) ?? me.companies[0] ?? null : null),
    [me, requested],
  )

  // Show the fantasy name in the address, not the id, keeping every other parameter.
  useEffect(() => {
    if (!company || requested === company.handle) return
    const params = new URLSearchParams(searchParams.toString())
    params.set('company', company.handle)
    router.replace(`${pathname}?${params.toString()}`)
  }, [company, requested, searchParams, pathname, router])

  const switchCompany = useCallback(
    (id: string) => {
      const next = me?.companies.find((c) => c.id === id)
      router.push(withCompany(pathname, next?.handle ?? id))
    },
    [router, pathname, me],
  )
  const scopedFetch = useCallback(
    (path: string, init?: RequestInit) => portalFetch(path, company?.id ?? null, init),
    [company?.id],
  )

  const items = useMemo(() => (company ? visibleNav(company) : []), [company])
  const overviewVisible = items.some((i) => i.href === '/portal')
  useEffect(() => {
    if (company && pathname === '/portal' && !overviewVisible && items.length > 0) {
      router.replace(withCompany(firstVisibleHref(items), company.handle))
    }
  }, [company, pathname, overviewVisible, items, router])

  async function signOut() {
    await supabase.auth.signOut()
    router.replace('/')
  }

  if (error) {
    return <div className="portal-light flex min-h-screen items-center justify-center bg-white text-sm text-neutral-500">{error}</div>
  }
  if (!me || !company) {
    return (
      <div className="portal-light flex min-h-screen items-center justify-center bg-white">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    )
  }

  return (
    <PortalProvider value={{ me, company, switchCompany, fetch: scopedFetch, barSlot, compact: bar.compact }}>
      <div
        className="portal-light min-h-screen bg-white text-neutral-900"
        style={{ '--portal-sticky-top': `${bar.stickyTop}px` } as React.CSSProperties}
      >
        <div ref={bar.stickyRef} className="sticky top-0 z-30">
        {me.viewAs && (
          <div className={`bg-[#556b2f] px-6 text-center text-white ${bar.compact ? 'py-1 text-[11px]' : 'py-2 text-xs'}`}>
            Viewing the portal as {company.name} sees it.{' '}
            {company.isCompanyAdmin ? 'Team changes you make here are made as Wolthers staff.' : 'Read-only.'}
          </div>
        )}
        <PortalTopNav
          compact={bar.compact}
          slotRef={setBarSlot}
          pathname={pathname}
          items={items}
          logoUrl={company.logoUrl}
          query={linkQuery}
          companyId={company.id}
          companyHandle={company.handle}
          companies={me.companies.map((c) => ({ id: c.id, name: c.name }))}
          onSwitchCompany={switchCompany}
          onSignOut={signOut}
        />
        </div>
        <main className="mx-auto max-w-[1280px] px-8 py-7">{children}</main>
      </div>
    </PortalProvider>
  )
}
