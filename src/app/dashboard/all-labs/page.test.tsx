import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb } from '@/lib/dashboard/test-db'

const h = vi.hoisted(() => ({ user: { id: 'u' } as { id: string } | null, db: null as any }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => ({ ...h.db, auth: { getUser: async () => ({ data: { user: h.user }, error: null }) } }) }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`) } }))
vi.mock('@/components/layout/main-layout', () => ({ MainLayout: () => null }))
vi.mock('@/components/dashboard/all-labs-view', () => ({ AllLabsView: () => null }))

import AllLabsPage from './page'

const laboratories = [
  { id: 'santos', name: 'W', city: 'Santos', country: 'Brazil', type: 'hq' },
  { id: 'bun', name: 'W', city: 'Buenaventura', country: 'Colombia', type: 'lab' },
]
const signIn = (profile: Record<string, unknown>) => {
  h.db = fakeDb({ laboratories, profiles: [{ id: 'u', is_global_admin: false, ...profile }] })
}
beforeEach(() => { h.user = { id: 'u' } })

describe('All labs page', () => {
  it.each([
    ['Buenaventura staff', { laboratory_id: 'bun', qc_role: 'lab_personnel' }],
    ['a global admin outside Santos', { laboratory_id: 'bun', qc_role: 'global_admin', is_global_admin: true }],
    ['a client login', { laboratory_id: 'santos', qc_role: 'client' }],
  ])('sends %s to the main page', async (_name, profile) => {
    signIn(profile)
    await expect(AllLabsPage()).rejects.toThrow('redirect /')
  })

  it('sends a signed-out visitor to the main page, which asks for a login', async () => {
    signIn({ laboratory_id: 'santos', qc_role: 'lab_personnel' })
    h.user = null
    await expect(AllLabsPage()).rejects.toThrow('redirect /')
  })

  it('opens for Santos staff', async () => {
    signIn({ laboratory_id: 'santos', qc_role: 'lab_personnel' })
    const page = await AllLabsPage()
    expect(page.props.children.props).toEqual({ ownLabId: 'santos' })
  })
})
