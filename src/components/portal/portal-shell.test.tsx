// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'

const nav = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => '/portal',
  useSearchParams: () => new URLSearchParams('company=11111111-1111-4111-8111-111111111111'),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { signOut: vi.fn() } } }))
vi.mock('@/lib/portal/use-portal-filters', () => ({ usePortalFilters: () => ({ linkQuery: '' }) }))

import { PortalShell } from './portal-shell'
import { PORTAL_ACCESS_HQ_ONLY } from '@/lib/auth/lab-scope'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); nav.replace.mockClear() })

const me403 = (error: string) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error }), { status: 403 })))

describe('PortalShell: a 403 from /api/portal/me', () => {
  it("a confined lab's staff see the Santos message in place, not the no-access page", async () => {
    me403(PORTAL_ACCESS_HQ_ONLY)
    render(<PortalShell><div>content</div></PortalShell>)
    expect(await screen.findByText(PORTAL_ACCESS_HQ_ONLY)).toBeTruthy()
    expect(nav.replace).not.toHaveBeenCalled()
    expect(screen.queryByText('content')).toBeNull()
  })

  it('any other 403 still goes to the no-access page', async () => {
    me403('No QC portal access')
    render(<PortalShell><div>content</div></PortalShell>)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/auth/no-access'))
  })
})

describe('PortalShell: the address names the company by its fantasy name', () => {
  const ID = '11111111-1111-4111-8111-111111111111'
  const me = {
    kind: 'staff', fullName: 'Ana', email: 'a@w.com', viewAs: true,
    companies: [{ id: ID, name: 'Swiss Water', handle: 'swiss-water', logoUrl: null, keys: { views: ['qc_certificates'], capabilities: [] }, isCompanyAdmin: false }],
  }

  it('an id in the address is replaced by the handle, and /api/portal/me is asked once', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(me), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<PortalShell><div>content</div></PortalShell>)
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/portal?company=swiss-water'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('finds the company by id, handle or the name as typed', async () => {
    const { findRequestedCompany } = await import('./portal-shell')
    expect(findRequestedCompany(me as any, ID)?.id).toBe(ID)
    expect(findRequestedCompany(me as any, 'swiss-water')?.id).toBe(ID)
    expect(findRequestedCompany(me as any, 'Swiss Water')?.id).toBe(ID)
    expect(findRequestedCompany(me as any, 'other')).toBeUndefined()
    expect(findRequestedCompany(me as any, null)).toBeUndefined()
  })
})
