import { describe, expect, it } from 'vitest'
import {
  contractKeyForms, contractKeyOf, earlierRowKeysByGroup, eventRowKeysOf, isTbiShipper, normalizeContractNr, numberForms, pickShipperId,
  rowKeyOf, rowKeysOf, stateOfKeys, storedContractKeysOf, type Keyed,
} from './keys'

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

describe('the keys a row had before', () => {
  const sample = (over: Partial<Keyed>): Keyed => ({ ...base, ...over })
  const linked = sample({ contract_id: 'k1', buyer_contract_nr: 'po-1 ', qc_client_contract_nr: '4500012345', wolthers_contract_nr: '43163/26' })

  it('lists every number a sample carries, in contractKeyOf order, and its sys contract first', () => {
    expect(numberForms(linked)).toEqual(['n:cl1:PO-1', 'n:cl1:4500012345', 'n:cl1:43163/26'])
    expect(numberForms({ ...linked, client_id: null })).toEqual([])
    expect(numberForms(sample({ buyer_contract_nr: '1/26', wolthers_contract_nr: ' 1/26' }))).toEqual(['n:cl1:1/26'])
    expect(contractKeyForms(linked)).toEqual(['c:k1', 'n:cl1:PO-1', 'n:cl1:4500012345', 'n:cl1:43163/26'])
    // The key a sample has now is always one of them.
    expect(contractKeyForms(linked)).toContain(contractKeyOf(linked))
    const unlinked = sample({ wolthers_contract_nr: 'W-55' })
    expect(contractKeyForms(unlinked)).toEqual([contractKeyOf(unlinked)])
  })

  it('reads stored rows and requests under every form of every sample, once', () => {
    expect(storedContractKeysOf([linked, sample({ buyer_contract_nr: 'PO-1' }), sample({ client_id: null, wolthers_contract_nr: 'X' })]))
      .toEqual(['c:k1', 'n:cl1:PO-1', 'n:cl1:4500012345', 'n:cl1:43163/26'])
  })

  it('looks the changes up by every key a row of these contracts can have had', () => {
    expect(eventRowKeysOf(['c:k1', 'n:cl1:4500012345'], [{ id: 'leg1', contract_id: 'k1' }, { id: 'leg2', contract_id: 'k1' }]).sort())
      .toEqual(['c:k1|leg1', 'c:k1|leg2', 'c:k1|none', 'n:cl1:4500012345|none'])
  })

  it('gives a group every form of every member: its own key first, then the newest member\'s', () => {
    const early = sample({ wolthers_contract_nr: '43163/26' })            // known by its Wolthers nr only
    const later = sample({ contract_id: 'k1', buyer_contract_nr: 'PO-1', wolthers_contract_nr: '43163/26' })
    expect(earlierRowKeysByGroup(new Map([['c:k1', [early, later]]]))).toEqual(new Map([
      ['c:k1', ['c:k1|none', 'n:cl1:PO-1|none', 'n:cl1:43163/26|none']],
    ]))
  })

  it('leaves out a form two groups claim, for both', () => {
    const a = sample({ contract_id: 'k1', qc_client_contract_nr: '4500012345', wolthers_contract_nr: '43163/26' })
    const b = sample({ contract_id: 'k2', qc_client_contract_nr: '4500012345', wolthers_contract_nr: '43164/26' })
    // An unlinked sample under that shared number is a third group, keyed by it.
    const c = sample({ qc_client_contract_nr: '4500012345' })
    expect(earlierRowKeysByGroup(new Map([['c:k1', [a]], ['c:k2', [b]], ['n:cl1:4500012345', [c]]]))).toEqual(new Map([
      ['c:k1', ['c:k1|none', 'n:cl1:43163/26|none']],
      ['c:k2', ['c:k2|none', 'n:cl1:43164/26|none']],
      ['n:cl1:4500012345', []],
    ]))
  })

  it('reads a row by its own key first, its state from the first key that has one', () => {
    expect(rowKeysOf({ rowKey: 'c:k1|l1', legacyRowKeys: ['c:k1|none', 'c:k1|l1', 'n:cl1:PO-1|none'] }))
      .toEqual(['c:k1|l1', 'c:k1|none', 'n:cl1:PO-1|none'])
    const state = new Map([['n:cl1:PO-1|none', 'older'], ['c:k1|none', 'newer']])
    expect(stateOfKeys(['c:k1|l1', 'c:k1|none', 'n:cl1:PO-1|none'], state)).toBe('newer')
    expect(stateOfKeys(['c:k1|l1', 'n:cl1:PO-1|none'], state)).toBe('older')
    expect(stateOfKeys(['c:k1|l1'], state)).toBeUndefined()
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
