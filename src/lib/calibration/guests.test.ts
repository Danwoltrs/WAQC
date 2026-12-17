import { describe, expect, it } from 'vitest'
import { cleanCompanyRequest, toCompanyRequest } from './company-requests'
import { companyKey, findTableCompany, nextDisplayOrder } from './table-companies'

describe('companies typed at join', () => {
  const list = [
    { id: 'a', name: 'Acme Coffee', display_order: 0 },
    { id: 'b', name: 'Café Ltda', display_order: 3 },
  ]

  it('matches a company already on the list whatever the spacing or case', () => {
    expect(companyKey('  ACME   coffee ')).toBe('acme coffee')
    expect(findTableCompany(list, 'acme  COFFEE')?.id).toBe('a')
    expect(findTableCompany(list, 'CAFÉ LTDA')?.id).toBe('b')
    expect(findTableCompany(list, 'Acme')).toBeUndefined()
  })

  it('puts a new company after the last one', () => {
    expect(nextDisplayOrder(list)).toBe(4)
    expect(nextDisplayOrder([])).toBe(0)
  })
})

describe('register your company', () => {
  const ok = { company_name: ' Acme  Coffee ', country: 'Japan', role: 'roaster', contact_name: 'Ana Lima', email: ' Ana@Acme.JP ', phone: '' }

  it('cleans a request', () => {
    const r = cleanCompanyRequest(ok)
    expect(r).toEqual({ ok: true, value: { company_name: 'Acme Coffee', country: 'Japan', role: 'roaster', contact_name: 'Ana Lima', email: 'ana@acme.jp', phone: null } })
  })

  it('needs the company, a name and a valid email', () => {
    expect(cleanCompanyRequest({ ...ok, company_name: ' ' })).toEqual({ ok: false, error: 'company_required' })
    expect(cleanCompanyRequest({ ...ok, contact_name: '' })).toEqual({ ok: false, error: 'name_required' })
    expect(cleanCompanyRequest({ ...ok, email: 'ana@' })).toEqual({ ok: false, error: 'invalid_email' })
    expect(cleanCompanyRequest(null)).toEqual({ ok: false, error: 'company_required' })
  })

  it('takes an unknown role as other', () => {
    const r = cleanCompanyRequest({ ...ok, role: 'admin' })
    expect(r.ok && r.value.role).toBe('other')
  })

  it('names the linked client by its trade name', () => {
    const row = { id: 'r', participant_id: null, company_name: 'Acme', country: null, role: 'buyer', contact_name: 'Ana', email: 'a@b.co', phone: null, status: 'linked', company_id: 'c', created_at: '2026-12-17', companies: { name: 'Acme Coffee Ltd', fantasy_name: 'Acme' } }
    expect(toCompanyRequest(row).linked_name).toBe('Acme')
    expect(toCompanyRequest({ ...row, companies: null }).linked_name).toBeNull()
  })
})
