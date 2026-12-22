import { describe, expect, it } from 'vitest'
import { fakeDb } from './test-db'
import { labCity, loadDashboardViewer } from './viewer'

const LEGAL = 'WOLTHERS & ASSOCIATES CORRETORA DE MERCADORIAS LTDA'
const laboratories = [
  { id: 'santos', name: LEGAL, city: 'Santos', country: 'Brazil', type: 'hq', pre_cert_check: false },
  { id: 'bun', name: 'Wolthers Colombia SAS', city: 'Buenaventura', country: 'Colombia', type: 'lab', pre_cert_check: true },
]
const view = (profile: Record<string, unknown>, requested: string | null) =>
  loadDashboardViewer(fakeDb({ laboratories, profiles: [{ id: 'u', is_global_admin: false, ...profile }] }), 'u', requested)

const santosStaff = { laboratory_id: 'santos', qc_role: 'lab_personnel' }

describe('loadDashboardViewer', () => {
  it.each([
    ['Santos staff, own lab', santosStaff, null, 'santos', false, true],
    ['Santos staff looking at Buenaventura', santosStaff, 'bun', 'bun', true, true],
    ['Santos staff asking for their own lab', santosStaff, 'santos', 'santos', false, true],
    ['Santos staff asking for a lab that does not exist', santosStaff, 'nope', 'santos', false, true],
    ['Buenaventura staff asking for Santos', { laboratory_id: 'bun', qc_role: 'lab_quality_manager' }, 'santos', 'bun', false, false],
    ['a global admin in Buenaventura', { laboratory_id: 'bun', qc_role: 'global_admin', is_global_admin: true }, 'santos', 'bun', false, false],
    ['a global admin with no lab works in Santos', { laboratory_id: null, qc_role: 'global_admin', is_global_admin: true }, 'bun', 'santos', false, false],
  ])('%s', async (_name, profile, requested, lab, readOnly, canSeeAllLabs) => {
    const v = await view(profile, requested)
    expect(v?.lab.id).toBe(lab)
    expect(v?.readOnly).toBe(readOnly)
    expect(v?.canSeeAllLabs).toBe(canSeeAllLabs)
  })

  it.each(['client', 'supplier', 'buyer'])('a %s login is nobody here, even bound to Santos', async (qc_role) => {
    expect(await view({ laboratory_id: 'santos', qc_role }, null)).toBeNull()
  })

  it('carries whether the lab works with pre-certificates', async () => {
    expect((await view(santosStaff, 'bun'))?.lab).toEqual({ id: 'bun', city: 'Buenaventura', preCertCheck: true })
  })

  it('throws when the profile or the laboratories cannot be read', async () => {
    const tables = { laboratories, profiles: [{ id: 'u', ...santosStaff }] }
    await expect(loadDashboardViewer(fakeDb(tables, { failing: ['profiles'] }), 'u', null)).rejects.toThrow()
    await expect(loadDashboardViewer(fakeDb(tables, { failing: ['laboratories'] }), 'u', null)).rejects.toThrow()
  })
})

describe('labCity', () => {
  it('is the city, else the short lab name, never the legal name', () => {
    expect(labCity({ name: LEGAL, city: 'Santos', country: 'Brazil' })).toBe('Santos')
    expect(labCity({ name: LEGAL, city: ' ', country: 'Brazil' })).toBe('Wolthers Brazil')
  })
})
