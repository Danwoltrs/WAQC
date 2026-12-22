import { describe, expect, it } from 'vitest'
import { contractKeyOf, isTbiShipper, normalizeContractNr, pickShipperId, rowKeyOf } from './keys'

const base = { contract_id: null, client_id: 'cl1', buyer_contract_nr: null, qc_client_contract_nr: null, wolthers_contract_nr: null }

describe('normalizeContractNr', () => {
  it('trims, upper-cases, empty is null', () => {
    expect(normalizeContractNr(' 40994/25 ')).toBe('40994/25')
    expect(normalizeContractNr('ir0008750-1')).toBe('IR0008750-1')
    expect(normalizeContractNr('   ')).toBeNull()
  })
})

describe('contractKeyOf', () => {
  it('uses contract id, else client + normalized nr, else null', () => {
    expect(contractKeyOf({ ...base, contract_id: 'k1' })).toBe('c:k1')
    expect(contractKeyOf({ ...base, buyer_contract_nr: ' 4500012345' })).toBe(contractKeyOf({ ...base, buyer_contract_nr: '4500012345 ' }))
    expect(contractKeyOf({ ...base, wolthers_contract_nr: '43163/26' })).toBe('n:cl1:43163/26')
    expect(contractKeyOf(base)).toBeNull()
  })
  it('needs a client for the number form', () => {
    expect(contractKeyOf({ ...base, client_id: null, wolthers_contract_nr: '1/26' })).toBeNull()
  })
})

describe('rowKeyOf', () => {
  it('joins contract key and shipment', () => {
    expect(rowKeyOf('c:k1', null)).toBe('c:k1|none')
    expect(rowKeyOf('c:k1', 's9')).toBe('c:k1|s9')
  })
})

describe('shipper', () => {
  const names: Record<string, string> = { s1: 'T.B.I.', s2: 'Cooxupé' }
  const nameOf = (id: string) => names[id] ?? null
  it('detects T.B.I.', () => {
    expect(isTbiShipper(' t.b.i. ')).toBe(true)
    expect(isTbiShipper(null)).toBe(true)
    expect(isTbiShipper('Mitsui')).toBe(false)
  })
  it('falls back to the seller', () => {
    expect(pickShipperId('s1', 's2', nameOf)).toBe('s2')
    expect(pickShipperId(null, 's2', nameOf)).toBe('s2')
    expect(pickShipperId('s2', 's1', nameOf)).toBe('s2')
  })
})
