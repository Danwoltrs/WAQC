import { describe, it, expect } from 'vitest'
import { contractFamilyFollowUps, pssFollowUps, withoutRegistered } from './ss-follow-ups'

const sibling = (id: string, seller: string, importerRef: string, contract_id: string | null = null) => ({
  id, tracking_number: `SAN-${id}/26`, importer_name: 'Bernhard Rothfos GmbH', buyer_contract_nr: importerRef,
  seller_contract_nr: seller, wolthers_contract_nr: null, contract_id,
})
// The PSS of the screenshot: one lot, three contracts (S0144 is the lab unit).
const labUnit = {
  id: 'pss-1', tracking_number: 'SAN-00001/26', seller_name: 'Nucoffee', importer_name: 'Rothfos GmbH',
  seller_contract_nr: '2026-S0144', buyer_contract_nr: 'P101420-1', wolthers_contract_nr: null, contract_id: null,
  sub_contracts: [sibling('pss-2', '2026-S0145', 'P101421-1', 'c-2'), sibling('pss-3', '2026-S0146', 'P101422-1')],
}
const solo = { id: 'pss-solo', seller_contract_nr: 'X', sub_contracts: [] }

describe('pssFollowUps', () => {
  it('lists the other contracts when the lab unit (contract #1) is picked', () => {
    expect(pssFollowUps([solo, labUnit], 'pss-1')).toEqual([
      { kind: 'pss', id: 'pss-2', contractId: 'c-2', label: '2026-S0145 · Bernhard Rothfos GmbH P101421-1' },
      { kind: 'pss', id: 'pss-3', contractId: null, label: '2026-S0146 · Bernhard Rothfos GmbH P101422-1' },
    ])
  })

  it('lists the lab unit and the other siblings when a sibling is picked: the same whichever contract comes first', () => {
    expect(pssFollowUps([labUnit], 'pss-2').map((f) => f.id)).toEqual(['pss-1', 'pss-3'])
    expect(pssFollowUps([labUnit], 'pss-2')[0].label).toBe('2026-S0144 · Rothfos GmbH P101420-1')
  })

  it('is empty for a single-contract PSS or one not in the list', () => {
    expect(pssFollowUps([solo, labUnit], 'pss-solo')).toEqual([])
    expect(pssFollowUps([labUnit], 'nope')).toEqual([])
    expect(pssFollowUps([labUnit], '')).toEqual([])
  })

  it('never names a contract by the internal lab number', () => {
    const bare = { id: 'pss-9', tracking_number: 'SAN-00009/26', sub_contracts: [{ id: 'pss-10', tracking_number: 'SAN-00010/26' }] }
    for (const f of pssFollowUps([bare], 'pss-9')) expect(f.label).not.toMatch(/SAN/)
  })
})

describe('contractFamilyFollowUps', () => {
  it('names each member by its own number as sys prints it', () => {
    const member = {
      id: 'c-b', contract_number: '42089/26', split_suffix: 'B', relation: 'child' as const, status: 'active',
      buyer_reference: 'B-REF', seller_reference: '027/26', volume_bags: 100, bag_type: null, shipment_period_start: null,
      buyer: { id: 'co', fantasy_name: 'Blaser', name: 'Blaser Trading AG' }, end_buyer: null,
    }
    expect(contractFamilyFollowUps([member])).toEqual([
      { kind: 'contract', id: 'c-b', contractNumber: '42089/26B', label: '42089/26B · 027/26 · Blaser B-REF' },
    ])
    expect(contractFamilyFollowUps(undefined)).toEqual([])
  })
})

describe('withoutRegistered', () => {
  it('drops contracts that already have a live SS, by PSS link or by contract', () => {
    const items = pssFollowUps([labUnit], 'pss-1')
    expect(withoutRegistered(items, { pssIds: ['pss-3'], contractIds: [] }).map((f) => f.id)).toEqual(['pss-2'])
    expect(withoutRegistered(items, { pssIds: [], contractIds: ['c-2'] }).map((f) => f.id)).toEqual(['pss-3'])
    const family = [{ kind: 'contract' as const, id: 'c-b', contractNumber: '42089/26B', label: 'x' }]
    expect(withoutRegistered(family, { pssIds: [], contractIds: ['c-b'] })).toEqual([])
  })
})
