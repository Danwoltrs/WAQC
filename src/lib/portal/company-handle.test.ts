// src/lib/portal/company-handle.test.ts
import { describe, expect, it, vi } from 'vitest'
import { assignHandles, companiesByHandle, companyHandle, handleSearchPattern, isCompanyHandle, uniqueHandleFor } from './company-handle'

describe('companyHandle', () => {
  it('turns a fantasy name into an address-friendly handle', () => {
    expect(companyHandle('Swiss Water')).toBe('swiss-water')
    expect(companyHandle('  Café Brasil & Co. ')).toBe('cafe-brasil-co')
    expect(companyHandle("Peet's Coffee")).toBe('peet-s-coffee')
    expect(companyHandle('Ñandú Exportadora')).toBe('nandu-exportadora')
  })

  it('is empty when nothing usable is left', () => {
    expect(companyHandle('')).toBe('')
    expect(companyHandle(null)).toBe('')
    expect(companyHandle(' -- ')).toBe('')
  })
})

describe('isCompanyHandle', () => {
  it('takes only lower-case letters, digits and single dashes', () => {
    expect(isCompanyHandle('swiss-water')).toBe(true)
    expect(isCompanyHandle('Swiss-Water')).toBe(false)
    expect(isCompanyHandle('swiss--water')).toBe(false)
    expect(isCompanyHandle('-swiss')).toBe(false)
    expect(isCompanyHandle('')).toBe(false)
  })
})

describe('handleSearchPattern', () => {
  const finds = (handle: string, name: string) => new RegExp(handleSearchPattern(handle), 'i').test(name)

  it('finds the names whose handle could match, accents and punctuation included', () => {
    expect(finds('swiss-water', 'Swiss Water')).toBe(true)
    expect(finds('cafe-brasil-co', 'Café Brasil & Co.')).toBe(true)
    expect(finds('peet-s-coffee', "Peet's Coffee")).toBe(true)
  })

  it('is anchored, so a short handle does not pull in every longer name', () => {
    expect(finds('co', 'Coffee Co')).toBe(false)
    expect(finds('swiss-water', 'Swiss Water Decaf')).toBe(false)
  })
})

describe('assignHandles', () => {
  it('gives each company its handle, and its id when the handle is shared or empty', () => {
    const out = assignHandles([
      { id: 'a', name: 'Swiss Water' },
      { id: 'b', name: 'Twin Co' },
      { id: 'c', name: 'Twin, Co.' },
      { id: 'd', name: '--' },
    ])
    expect(out.map((c) => c.handle)).toEqual(['swiss-water', 'b', 'c', 'd'])
  })
})

/** A companies table that answers the .or(imatch) search like PostgREST would. */
function fakeAdmin(rows: { id: string; name: string | null; fantasy_name: string | null; is_qc_client?: boolean }[]) {
  return {
    from: () => ({
      select: () => ({
        or: (filter: string) => ({
          limit: async () => {
            const pattern = /imatch\."([^"]+)"/.exec(filter)![1]
            const re = new RegExp(pattern, 'i')
            return { data: rows.filter((r) => re.test(r.fantasy_name ?? '') || re.test(r.name ?? '')), error: null }
          },
        }),
      }),
    }),
  } as any
}

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'

describe('companiesByHandle', () => {
  it('matches on the display name: the fantasy name, else the legal name', async () => {
    const admin = fakeAdmin([
      { id: A, name: 'Swiss Water Decaffeinated Coffee Inc.', fantasy_name: 'Swiss Water' },
      { id: B, name: 'Swiss Water', fantasy_name: 'Other Brand' },
      { id: C, name: 'Swiss Water', fantasy_name: null },
    ])
    expect(await companiesByHandle(admin, 'swiss-water')).toEqual([A, C])
  })
})

describe('uniqueHandleFor', () => {
  it('is the handle when no other company goes by it', async () => {
    const admin = fakeAdmin([{ id: A, name: 'Legal', fantasy_name: 'Swiss Water' }])
    expect(await uniqueHandleFor(admin, A, 'Swiss Water')).toBe('swiss-water')
  })

  it('is the id when another company shares the name', async () => {
    const admin = fakeAdmin([
      { id: A, name: 'Legal', fantasy_name: 'Swiss Water' },
      { id: B, name: 'Swiss Water', fantasy_name: null },
    ])
    expect(await uniqueHandleFor(admin, A, 'Swiss Water')).toBe(A)
  })

  it('goes to the QC client when the other companies by that name are not QC clients', async () => {
    const admin = fakeAdmin([
      { id: A, name: 'Dunkin Brands', fantasy_name: 'Dunkin', is_qc_client: true },
      { id: B, name: 'DUNKIN', fantasy_name: null, is_qc_client: false },
    ])
    expect(await uniqueHandleFor(admin, A, 'Dunkin')).toBe('dunkin')
    expect(await uniqueHandleFor(admin, B, 'DUNKIN')).toBe(B)
    expect(await companiesByHandle(admin, 'dunkin')).toEqual([A])
  })

  it('is the id when two QC clients share the name', async () => {
    const admin = fakeAdmin([
      { id: A, name: 'Twin Co', fantasy_name: null, is_qc_client: true },
      { id: B, name: 'Twin, Co.', fantasy_name: null, is_qc_client: true },
    ])
    expect(await uniqueHandleFor(admin, A, 'Twin Co')).toBe(A)
  })

  it('is the id when the lookup fails: the portal still opens', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const admin = {
      from: () => ({ select: () => ({ or: () => ({ limit: async () => ({ data: null, error: { message: 'down' } }) }) }) }),
    } as any
    expect(await uniqueHandleFor(admin, A, 'Dunkin')).toBe(A)
    log.mockRestore()
  })
})
