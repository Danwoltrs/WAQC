// src/app/api/portal/me/route.test.ts
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u-1' } } }) } }) }))
vi.mock('@/lib/auth/access-kind', () => ({ accessKindForUser: async () => 'staff' }))
const profileRow = { current: null as any }
// The type of the staff member's laboratory (profileRow.current.laboratory_id).
const labType = { current: 'hq' as string | null }
vi.mock('@/lib/portal/qc-portal-gate', async (orig) => ({
  ...(await orig<any>()),
  portalServiceClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === 'laboratories' ? { type: labType.current } : profileRow.current,
            error: null,
          }),
        }),
      }),
    }),
  }),
}))
// Companies by handle: 'fantasy-roasters' is one company, 'twin-co' is two.
vi.mock('@/lib/portal/company-handle', async (orig) => {
  const real = await orig<any>()
  const byHandle: Record<string, string[]> = {
    'fantasy-roasters': ['11111111-1111-4111-8111-111111111111'],
    'twin-co': ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'],
  }
  return {
    ...real,
    companiesByHandle: async (_admin: unknown, handle: string) => byHandle[handle] ?? [],
    uniqueHandleFor: async (_admin: unknown, id: string, name: string) =>
      (byHandle[real.companyHandle(name)] ?? []).length === 1 ? real.companyHandle(name) : id,
  }
})
vi.mock('@/lib/portal/invite-service', () => ({ loadCompanyIdentity: async () => ({ name: 'Fantasy Roasters', logoUrl: 'https://x/logo.png' }) }))

import { GET } from './route'
import { PORTAL_ACCESS_HQ_ONLY } from '@/lib/auth/lab-scope'

describe('GET /api/portal/me', () => {
  it('tells a staff caller without ?company what to do, keeping the 400', async () => {
    const res = await GET({ nextUrl: new URL('http://x/api/portal/me') } as any)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Open a client page and choose “View as client”.')
  })

  const CO = '11111111-1111-4111-8111-111111111111'
  const viewAs = () => GET({ nextUrl: new URL(`http://x/api/portal/me?company=${CO}`) } as any)

  it('a portal manager views the company as its admin would, so the Team page shows', async () => {
    profileRow.current = { full_name: 'Ana', email: 'ana@wolthers.com', qc_role: 'lab_quality_manager', is_global_admin: false }
    const body = await (await viewAs()).json()
    expect(body.viewAs).toBe(true)
    expect(body.companies).toEqual([expect.objectContaining({ id: CO, name: 'Fantasy Roasters', logoUrl: 'https://x/logo.png', isCompanyAdmin: true })])
  })

  it('a global admin flag alone is enough', async () => {
    profileRow.current = { full_name: 'D', email: 'd@wolthers.com', qc_role: 'lab_personnel', is_global_admin: true }
    expect((await (await viewAs()).json()).companies[0].isCompanyAdmin).toBe(true)
  })

  it('other staff view it read-only, without the Team page', async () => {
    profileRow.current = { full_name: 'Lab', email: 'lab@wolthers.com', qc_role: 'lab_personnel', is_global_admin: false }
    const body = await (await viewAs()).json()
    expect(body.viewAs).toBe(true)
    expect(body.companies[0].isCompanyAdmin).toBe(false)
  })

  it('a staff profile that cannot be read never opens the Team page', async () => {
    profileRow.current = null
    expect((await (await viewAs()).json()).companies[0].isCompanyAdmin).toBe(false)
  })

  it("a confined lab's staff cannot view a client's portal: 403 with the Santos message", async () => {
    profileRow.current = { full_name: 'Gt', email: 'gt@wolthers.com', qc_role: 'lab_quality_manager', is_global_admin: false, laboratory_id: 'lab-gt' }
    labType.current = 'lab'
    const res = await viewAs()
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe(PORTAL_ACCESS_HQ_ONLY)
  })

  it('HQ staff keep the view-as', async () => {
    profileRow.current = { full_name: 'Hq', email: 'hq@wolthers.com', qc_role: 'lab_quality_manager', is_global_admin: false, laboratory_id: 'lab-hq' }
    labType.current = 'hq'
    const res = await viewAs()
    expect(res.status).toBe(200)
    expect((await res.json()).viewAs).toBe(true)
  })

  describe('the company named by its fantasy name', () => {
    const open = (company: string) => GET({ nextUrl: new URL(`http://x/api/portal/me?company=${company}`) } as any)
    const staff = { full_name: 'Ana', email: 'ana@wolthers.com', qc_role: 'lab_quality_manager', is_global_admin: false }

    it('opened by id, it hands back the fantasy-name handle for the address', async () => {
      profileRow.current = staff
      labType.current = 'hq'
      const body = await (await open(CO)).json()
      expect(body.companies[0]).toMatchObject({ id: CO, handle: 'fantasy-roasters' })
    })

    it('opened by handle, it finds the company and keeps the handle', async () => {
      profileRow.current = staff
      labType.current = 'hq'
      const body = await (await open('fantasy-roasters')).json()
      expect(body.companies[0]).toMatchObject({ id: CO, handle: 'fantasy-roasters' })
    })

    it('a handle that names no company is a 404', async () => {
      profileRow.current = staff
      labType.current = 'hq'
      expect((await open('nobody-here')).status).toBe(404)
    })

    it('a handle two companies share says to open it from the client page', async () => {
      profileRow.current = staff
      labType.current = 'hq'
      const res = await open('twin-co')
      expect(res.status).toBe(400)
      expect((await res.json()).error).toMatch(/More than one client/)
    })

    it('the name as typed (spaces, capitals, accents) finds it too', async () => {
      profileRow.current = staff
      labType.current = 'hq'
      const body = await (await open('F%C3%A1ntasy%20Roasters')).json()
      expect(body.companies[0]).toMatchObject({ id: CO, handle: 'fantasy-roasters' })
    })

    it('an address with nothing usable is refused before any lookup', async () => {
      expect((await open('%20--%20')).status).toBe(400)
    })
  })
})
