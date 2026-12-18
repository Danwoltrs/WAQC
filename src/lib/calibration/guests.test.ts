import { describe, expect, it } from 'vitest'
import { cleanCompanyRequest, toCompanyRequest } from './company-requests'
import { companyKey, findTableCompany, nextDisplayOrder } from './table-companies'
import { keeperOf, personKey, samePerson, scoreMoves } from './seats'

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

describe('one seat per person', () => {
  it('matches a name or company however it is typed', () => {
    expect(personKey('  Lúcas   PRADO ')).toBe('lucas prado')
    expect(samePerson('Lucas Prado', 'lucas  prado')).toBe(true)
    expect(samePerson('Café-Ltda.', 'cafe ltda')).toBe(true)
    expect(samePerson('Lucas', 'Lucas Prado')).toBe(false)
    expect(samePerson('', '')).toBe(false)
    expect(samePerson('李明', '李明')).toBe(true)
  })

  it('keeps the seat with the most lots scored, else the first one taken', () => {
    const seats = [
      { id: 'a', joined_at: '2026-12-18T10:00:00Z' },
      { id: 'b', joined_at: '2026-12-18T10:05:00Z' },
      { id: 'c', joined_at: '2026-12-18T10:09:00Z' },
    ]
    expect(keeperOf(seats, new Map([['b', 3], ['c', 1]])).id).toBe('b')
    expect(keeperOf(seats, new Map()).id).toBe('a')
  })

  it('folds scores in: new lots move over, the later save wins a lot both scored', () => {
    const kept = [
      { id: 'k1', sample_id: 's1', updated_at: '2026-12-18T10:10:00Z' },
      { id: 'k2', sample_id: 's2', updated_at: '2026-12-18T10:30:00Z' },
    ]
    const other = [
      { id: 'o1', sample_id: 's1', updated_at: '2026-12-18T10:20:00Z' },
      { id: 'o2', sample_id: 's2', updated_at: '2026-12-18T10:15:00Z' },
      { id: 'o3', sample_id: 's3', updated_at: '2026-12-18T10:15:00Z' },
    ]
    expect(scoreMoves(kept, other)).toEqual({ move: ['o1', 'o3'], drop: ['k1'] })
  })
})
