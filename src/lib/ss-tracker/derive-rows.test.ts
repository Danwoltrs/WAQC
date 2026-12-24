import { describe, expect, it } from 'vitest'
import { buildTrackerRows } from './derive'
import { buildBaseRows } from './derive-rows'
import type { CertIn, ContractIn, LegIn, PssIn, SsIn, StateIn, TrackerInput } from './input'

const NAMES: Record<string, string> = { cl1: 'Ahold', sh1: 'Cooxupe', se1: 'Atlantica', tbi: 'T.B.I.' }

const pss = (over: Partial<PssIn> = {}): PssIn => ({
  id: 'p1', contract_id: 'k1', client_id: 'cl1', laboratory_id: 'lab1', seller_id: 'se1', exporter_id: 'sh1',
  buyer_contract_nr: null, qc_client_contract_nr: '4500012345', wolthers_contract_nr: '43163/26', seller_contract_nr: 'S-77',
  quality_description: 'Brazil NY 2/3 17/18 fine cup', bag_count: 320, container_count: 1, shipment_month: null,
  created_at: '2026-11-03T12:00:00Z', seller_requests: null, ...over,
})
const ss = (id: string, over: Partial<SsIn> = {}): SsIn => ({
  id, contract_id: null, client_id: 'cl1', linked_pss_sample_id: 'p1', buyer_contract_nr: null, qc_client_contract_nr: null,
  wolthers_contract_nr: null, container_nr: null, created_at: '2026-12-10T12:00:00Z', ...over,
})
const cert = (sample_id: string, over: Partial<CertIn> = {}): CertIn => ({
  sample_id, certificate_number: 'SAG-011995/26', is_rejected: false, issued_at: '2026-11-10T14:00:00Z', violations: [], ...over,
})
const contract = (over: Partial<ContractIn> = {}): ContractIn => ({
  id: 'k1', contract_number: '43163/26', buyer_reference: null, seller_reference: null, quality_description: null,
  volume_bags: null, shipment_period_start: '2026-12-01', cancelled_at: null, shipper_id: null, seller_id: null, ...over,
})
const leg = (id: string, over: Partial<LegIn> = {}): LegIn => ({
  id, contract_id: 'k1', vessel_name: null, booking_number: null, etd: null, etd_actual: null, transport_milestone: null,
  transport_milestone_at: null, load_status: null, ss_required: false, container_numbers: [], ...over,
})
const state = (row_key: string, over: Partial<StateIn> = {}): StateIn => ({
  row_key, stuffing_date: null, stuffing_time: null, stuffing_place: null, stuffing_source: null, confirmed_by_name: null,
  confirmed_at: null, next_step: null, closed_reason: null, closed_at: null, kept_open_at: null, ...over,
})
const byId = <T extends { id: string }>(...list: T[]) => new Map(list.map(x => [x.id, x]))
const certMap = (...list: CertIn[]) => new Map(list.map(c => [c.sample_id, c]))

// One approved PSS on sys contract k1 (no legs yet), client tracked for SS at lab1.
function fixture(over: Partial<TrackerInput> = {}): TrackerInput {
  return {
    today: '2026-12-21', pss: [pss()], ss: [], certs: certMap(cert('p1')), cuppedOn: new Map(),
    contracts: byId(contract()), legs: [], trackedClientLabs: new Set(['cl1|lab1']),
    companyName: id => (id ? NAMES[id] ?? '' : ''),
    state: new Map(), requests: [], priorSellerEmails: [], logisticsAsks: [], events: [],
    ...over,
  }
}

describe('buildBaseRows', () => {
  it('drops a contract whose approved PSS was certified before the launch date', () => {
    expect(buildBaseRows(fixture({ certs: certMap(cert('p1', { issued_at: '2026-10-31' })) }))).toEqual([])
    // 01:30 UTC on 1 Nov is still 31 Oct in Brazil
    expect(buildBaseRows(fixture({ certs: certMap(cert('p1', { issued_at: '2026-11-01T01:30:00Z' })) }))).toEqual([])
    expect(buildBaseRows(fixture({ certs: certMap(cert('p1', { issued_at: '2026-11-01' })) }))).toHaveLength(1)
    // the latest approval decides
    const two = [pss(), pss({ id: 'p2', created_at: '2026-11-12T12:00:00Z' })]
    const rows = buildBaseRows(fixture({ pss: two, certs: certMap(cert('p1', { issued_at: '2026-10-20' }), cert('p2', { issued_at: '2026-11-15' })) }))
    expect(rows.map(r => r.pssSampleId)).toEqual(['p2'])
  })

  it('shows no row while no PSS of the contract is approved', () => {
    expect(buildBaseRows(fixture({ certs: certMap(cert('p1', { is_rejected: true, certificate_number: 'R-SAG-011986/26' })) }))).toEqual([])
    expect(buildBaseRows(fixture({ certs: new Map() }))).toEqual([])
    expect(buildBaseRows(fixture({ pss: [pss({ contract_id: null, client_id: null })] }))).toEqual([])
  })

  it('includes an untracked client only when a leg has ss_required', () => {
    const untracked = { trackedClientLabs: new Set<string>() }
    expect(buildBaseRows(fixture(untracked))).toEqual([])
    expect(buildBaseRows(fixture({ ...untracked, legs: [leg('l1')] }))).toEqual([])
    const rows = buildBaseRows(fixture({ ...untracked, legs: [leg('l1'), leg('l2', { ss_required: true })] }))
    expect(rows.map(r => r.rowKey)).toEqual(['c:k1|l1', 'c:k1|l2'])
    expect(buildBaseRows(fixture({ trackedClientLabs: new Set(['cl1|lab2']) }))).toEqual([])
  })

  it('makes one row per sys leg, ordered by ETD, with legIndex/legCount', () => {
    const legs = [leg('l3'), leg('l2', { etd: '2027-01-05', vessel_name: 'MSC Anna' }), leg('l1', { etd: '2026-12-28', vessel_name: 'Maersk Lima' })]
    const rows = buildBaseRows(fixture({ legs }))
    expect(rows.map(r => r.rowKey)).toEqual(['c:k1|l1', 'c:k1|l2', 'c:k1|l3'])
    expect(rows.map(r => [r.legIndex, r.legCount])).toEqual([[1, 3], [2, 3], [3, 3]])
    expect(rows[0].otherLegs).toEqual([
      { rowKey: 'c:k1|l2', legIndex: 2, etd: '2027-01-05', vessel: 'MSC Anna' },
      { rowKey: 'c:k1|l3', legIndex: 3, etd: null, vessel: null },
    ])
    expect(rows.every(r => r.linkedToSys)).toBe(true)
  })

  it('groups PSS rows typed with different spacing into one contract', () => {
    const a = pss({ id: 'p1', contract_id: null, buyer_contract_nr: ' 4500012345', created_at: '2026-11-02T12:00:00Z' })
    const b = pss({ id: 'p2', contract_id: null, buyer_contract_nr: '4500012345 ', created_at: '2026-11-04T12:00:00Z' })
    const certs = certMap(cert('p1', { is_rejected: true, certificate_number: 'R-SAG-011980/26' }), cert('p2'))
    const rows = buildBaseRows(fixture({ pss: [a, b], contracts: new Map(), certs }))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ rowKey: 'n:cl1:4500012345|none', shipmentId: null, legIndex: null, linkedToSys: false })
    expect(rows[0].pss).toHaveLength(2)
  })

  it('joins a PSS without a sys contract to the sys contract carrying its number', () => {
    const rejectedFirst = pss({ id: 'p1', contract_id: null, qc_client_contract_nr: null, created_at: '2026-11-02T12:00:00Z' })
    const approvedOnSys = pss({ id: 'p2', qc_client_contract_nr: null, created_at: '2026-11-09T12:00:00Z' })
    const certs = certMap(cert('p1', { is_rejected: true, certificate_number: 'R-SAG-011986/26' }), cert('p2'))
    const rows = buildBaseRows(fixture({ pss: [rejectedFirst, approvedOnSys], certs }))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ rowKey: 'c:k1|none', approvedOnNth: 2, pssSampleId: 'p2', linkedToSys: true })
    expect(rows[0].pss.map(p => p.certificateNumber)).toEqual(['R-SAG-011986/26', 'SAG-011995/26'])

    // the approved one without the link still shows the sys contract
    const flipped = certMap(cert('p1'), cert('p2', { is_rejected: true, certificate_number: 'R-SAG-011990/26' }))
    const [row] = buildBaseRows(fixture({ pss: [rejectedFirst, approvedOnSys], certs: flipped, legs: [leg('l1')] }))
    expect(row).toMatchObject({ rowKey: 'c:k1|l1', pssSampleId: 'p1', approvedOnNth: 1, linkedToSys: true })
  })

  it('counts an SS carrying only the buyer number of a sys contract', () => {
    const onSys = pss({ buyer_contract_nr: 'PO-4711', qc_client_contract_nr: null })
    const loose = ss('s1', { linked_pss_sample_id: null, contract_id: null, buyer_contract_nr: 'po-4711 ' })
    const [row] = buildBaseRows(fixture({ pss: [onSys], ss: [loose] }))
    expect(row.ssReceived).toBe(1)
    expect(row.finished).toBe('received')
  })

  it('does not join on a number that two sys contracts share', () => {
    const shared = { qc_client_contract_nr: null, wolthers_contract_nr: '43163/26' }
    const list = [
      pss({ id: 'p1', contract_id: 'k1', ...shared }),
      pss({ id: 'p2', contract_id: 'k2', ...shared }),
      pss({ id: 'p3', contract_id: null, ...shared }),
    ]
    const rows = buildBaseRows(fixture({
      pss: list,
      certs: certMap(cert('p1'), cert('p2'), cert('p3')),
      contracts: byId(contract(), contract({ id: 'k2' })),
      ss: [ss('s1', { linked_pss_sample_id: null, wolthers_contract_nr: '43163/26' })],
    }))
    expect(rows.map(r => [r.rowKey, r.pss.length, r.ssReceived])).toEqual([
      ['c:k1|none', 1, 0], ['c:k2|none', 1, 0], ['n:cl1:43163/26|none', 1, 1],
    ])
  })

  it('does not join a PSS whose numbers point at two sys contracts', () => {
    const none = { qc_client_contract_nr: null }
    const x = pss({ id: 'p1', contract_id: 'k1', ...none, buyer_contract_nr: 'PO-1', wolthers_contract_nr: '43163/26' })
    const y = pss({ id: 'p2', contract_id: 'k2', ...none, buyer_contract_nr: 'PO-2', wolthers_contract_nr: '43164/26' })
    const contracts = byId(contract({ contract_number: '43163/26' }), contract({ id: 'k2', contract_number: '43164/26' }))
    const run = (u: PssIn) => buildBaseRows(fixture({
      pss: [x, y, u], contracts, certs: certMap(cert('p1'), cert('p2'), cert('u')),
      ss: [ss('s1', { linked_pss_sample_id: 'u' })],
    })).map(r => [r.rowKey, r.pss.length, r.ssReceived])
    // buyer nr of X, Wolthers nr of Y
    expect(run(pss({ id: 'u', contract_id: null, ...none, buyer_contract_nr: 'PO-1', wolthers_contract_nr: '43164/26' }))).toEqual([
      ['c:k1|none', 1, 0], ['c:k2|none', 1, 0], ['n:cl1:PO-1|none', 1, 1],
    ])
    // buyer nr of X, client nr = Y's Wolthers nr, no Wolthers nr of its own
    expect(run(pss({ id: 'u', contract_id: null, buyer_contract_nr: 'PO-1', qc_client_contract_nr: '43164/26', wolthers_contract_nr: null }))).toEqual([
      ['c:k1|none', 1, 0], ['c:k2|none', 1, 0], ['n:cl1:PO-1|none', 1, 1],
    ])
  })

  it('does not join a PSS whose Wolthers nr is another contract than the sys one', () => {
    // sub-contract 42977/26-2 shares buyer PO-1 with 42977/26 but has no linked PSS loaded
    const x = pss({ id: 'p1', qc_client_contract_nr: null, buyer_contract_nr: 'PO-1', wolthers_contract_nr: '42977/26' })
    const u = pss({ id: 'u', contract_id: null, qc_client_contract_nr: null, buyer_contract_nr: 'PO-1', wolthers_contract_nr: '42977/26-2' })
    const rows = buildBaseRows(fixture({
      pss: [x, u], contracts: byId(contract({ contract_number: '42977/26' })), certs: certMap(cert('p1'), cert('u')),
      ss: [ss('s1', { linked_pss_sample_id: 'u' }), ss('s2', { linked_pss_sample_id: null, buyer_contract_nr: 'PO-1', wolthers_contract_nr: '42977/26-2' })],
    }))
    expect(rows.map(r => [r.rowKey, r.pss.length, r.ssReceived])).toEqual([['c:k1|none', 1, 0], ['n:cl1:PO-1|none', 1, 2]])
  })

  it('history lists rejected PSS first, with every reason they were rejected for, and says approved on the 3rd sample', () => {
    const list = [
      pss({ id: 'p3', created_at: '2026-11-20T12:00:00Z' }),
      pss({ id: 'p1', created_at: '2026-11-02T12:00:00Z' }),
      pss({ id: 'p4', created_at: '2026-11-28T12:00:00Z' }),
      pss({ id: 'p2', created_at: '2026-11-09T12:00:00Z' }),
    ]
    const certs = certMap(
      cert('p1', { certificate_number: 'R-SAG-011986/26', is_rejected: true, issued_at: '2026-11-04T15:00:00Z', violations: ['Moisture 12.9% (max 12.5%)', 'Screen 17/18 below 80%'] }),
      cert('p2', { certificate_number: 'R-SAG-011990/26', is_rejected: true, issued_at: '2026-11-12T15:00:00Z', violations: ['Phenolic cup'] }),
      cert('p3', { certificate_number: 'SAG-011995/26', issued_at: '2026-11-24T15:00:00Z' }),
    )
    const [row] = buildBaseRows(fixture({ pss: list, certs, cuppedOn: new Map([['p1', '2026-11-03T18:00:00Z']]) }))
    expect(row.approvedOnNth).toBe(3)
    expect(row.pssSampleId).toBe('p3')
    expect(row.pss[0]).toEqual({
      certificateNumber: 'R-SAG-011986/26', rejected: true, cuppedOn: '2026-11-03T18:00:00Z', decidedOn: '2026-11-04T15:00:00Z',
      reason: 'Moisture 12.9% (max 12.5%); Screen 17/18 below 80%',
    })
    expect(row.pss[1].reason).toBe('Phenolic cup')
    expect(row.pss.map(p => [p.certificateNumber, p.rejected])).toEqual([
      ['R-SAG-011986/26', true], ['R-SAG-011990/26', true], ['SAG-011995/26', false], [null, false],
    ])
    expect(row.pss[3]).toEqual({ certificateNumber: null, rejected: false, cuppedOn: null, decidedOn: null, reason: null })
  })

  it('assigns an SS by container to its leg and fills the rest in leg order', () => {
    const legs = [
      leg('l1', { etd: '2027-01-05', container_numbers: ['MSKU1111111'] }),
      leg('l2', { etd: '2027-01-12', container_numbers: ['MSKU2222222', 'msku 3333333'] }),
    ]
    const list = [
      ss('s1', { container_nr: 'MSKU-3333333', created_at: '2026-12-01T12:00:00Z' }), // on leg 2
      ss('s2', { container_nr: null, created_at: '2026-12-02T12:00:00Z' }),          // fills leg 1
      ss('s3', { container_nr: 'TGHU9999999', created_at: '2026-12-03T12:00:00Z' }), // leg 1 full: leg 2
      ss('s4', { container_nr: 'msku3333333', created_at: '2026-11-30T12:00:00Z' }), // same container as s1, older: dropped
      ss('s5', { container_nr: null, created_at: '2026-12-04T12:00:00Z' }),          // both full: overflow to the last leg
    ]
    const certs = certMap(cert('p1'), cert('s4', { certificate_number: 'R-SAG-012001/26', is_rejected: true }))
    const rows = buildBaseRows(fixture({ legs, ss: list, certs }))
    expect(rows.map(r => r.containersExpected)).toEqual([1, 2])
    expect(rows.map(r => r.ssReceived)).toEqual([1, 3])
    expect(rows[1].ssRejected).toBe(0)
    expect(rows.map(r => r.containerNumbers)).toEqual([['MSKU1111111'], ['MSKU2222222', 'MSKU3333333']])
  })

  it('fills an open leg before a sailed one', () => {
    const legs = [leg('l1', { etd: '2026-12-10', etd_actual: '2026-12-12' }), leg('l2', { etd: '2027-01-10' })]
    const rows = buildBaseRows(fixture({ legs, ss: [ss('s1', { container_nr: null })] }))
    expect(rows.map(r => [r.ssReceived, r.finished])).toEqual([[0, 'sailed_without_ss'], [1, 'received']])
  })

  it('reads a sys container field holding two containers as two', () => {
    const legs = [
      leg('l1', { etd: '2027-01-05', container_numbers: ['TGHU1234567'] }),
      leg('l2', { etd: '2027-01-12', container_numbers: ['MSBU1480571/MSNU2310535'] }),
    ]
    const rows = buildBaseRows(fixture({ legs, ss: [ss('s1', { container_nr: 'MSNU 2310535' })] }))
    expect(rows.map(r => r.containersExpected)).toEqual([1, 2])
    expect(rows[1].containerNumbers).toEqual(['MSBU1480571', 'MSNU2310535'])
    expect(rows.map(r => r.ssReceived)).toEqual([0, 1])
  })

  it('matches each SS to one contract only, by its PSS link first', () => {
    const a = pss({ container_count: 5 })
    const b = pss({ id: 'p2', contract_id: null, buyer_contract_nr: '4500099999', qc_client_contract_nr: null, wolthers_contract_nr: null, container_count: 5 })
    const list = [
      ss('s1', { linked_pss_sample_id: 'p1', buyer_contract_nr: '4500099999' }), // link wins: A
      ss('s2', { linked_pss_sample_id: null, contract_id: 'k1' }),                // contract: A
      ss('s3', { linked_pss_sample_id: null, buyer_contract_nr: ' 4500099999 ' }), // client + number: B
      ss('s4', { linked_pss_sample_id: null, contract_id: 'k9' }),                // nothing
    ]
    const rows = buildBaseRows(fixture({ pss: [a, b], ss: list, certs: certMap(cert('p1'), cert('p2')) }))
    const received = Object.fromEntries(rows.map(r => [r.contractKey, r.ssReceived]))
    expect(received).toEqual({ 'c:k1': 2, 'n:cl1:4500099999': 1 })
  })

  it('counts a rejected SS as received and in ssRejected', () => {
    const certs = certMap(cert('p1'), cert('s1', { certificate_number: 'R-SAG-012001/26', is_rejected: true }), cert('s2', { certificate_number: 'SAG-012002/26' }))
    const [row] = buildBaseRows(fixture({
      pss: [pss({ container_count: 2 })],
      ss: [ss('s1', { container_nr: 'MSKU1111111' }), ss('s2', { container_nr: 'MSKU2222222' })],
      certs,
    }))
    expect(row.ssReceived).toBe(2)
    expect(row.ssRejected).toBe(1)
  })

  it('finishes as received when every container has an SS', () => {
    const two = { pss: [pss({ container_count: 2 })] }
    const s1 = ss('s1', { container_nr: 'MSKU1111111', created_at: '2026-12-15T12:00:00Z' })
    const s2 = ss('s2', { container_nr: 'MSKU2222222', created_at: '2026-12-20T01:30:00Z' })
    expect(buildBaseRows(fixture({ ...two, ss: [s1] }))[0].finished).toBeNull()
    const [row] = buildBaseRows(fixture({ ...two, ss: [s2, s1] }))
    expect(row.finished).toBe('received')
    expect(row.finishedOn).toBe('2026-12-19') // the latest SS, on its Brazil day
  })

  it('finishes a sailed leg without SS as sailed_without_ss on the ETD actual', () => {
    const rows = buildBaseRows(fixture({ legs: [
      leg('l1', { etd: '2026-12-10', etd_actual: '2026-12-12' }),
      leg('l2', { etd: '2026-12-15', transport_milestone: 'loaded_on_vessel', transport_milestone_at: '2026-12-16T02:00:00Z' }),
      leg('l3', { etd: '2026-12-18', load_status: 'arrived' }),
      leg('l4', { etd: '2027-01-10', transport_milestone: 'empty_to_shipper', load_status: 'planned' }),
    ] }))
    expect(rows.map(r => [r.finished, r.finishedOn])).toEqual([
      ['sailed_without_ss', '2026-12-12'],
      ['sailed_without_ss', '2026-12-15'],
      ['sailed_without_ss', '2026-12-18'],
      [null, null],
    ])
  })

  it('dates a loaded leg without actual dates on its planned ETD, and one without any date on a day that does not move', () => {
    const rows = buildBaseRows(fixture({ legs: [
      leg('l1', { etd: '2026-12-10', load_status: 'loaded' }),
      leg('l2', { load_status: 'loaded' }), // no date at all: the end of the ship month (Dec 26)
    ] }))
    expect(rows.map(r => [r.finished, r.finishedOn])).toEqual([
      ['sailed_without_ss', '2026-12-10'],
      ['sailed_without_ss', '2026-12-31'],
    ])
    // No ship month either: the day the PSS was approved, never today.
    const noMonth = fixture({ contracts: byId(contract({ shipment_period_start: null })), legs: [leg('l2', { load_status: 'loaded' })] })
    expect(buildBaseRows(noMonth).map(r => [r.shipMonth, r.finished, r.finishedOn])).toEqual([[null, 'sailed_without_ss', '2026-11-10']])
    expect(buildBaseRows({ ...noMonth, today: '2027-03-01' })[0].finishedOn).toBe('2026-11-10')
  })

  it('a leg sailed without any date leaves Done 30 days after the end of its ship month', () => {
    const undated = { legs: [leg('l1', { load_status: 'loaded' })] }
    expect(buildTrackerRows(fixture({ ...undated, today: '2027-01-30' })).map(r => [r.tab, r.finishedOn])).toEqual([['done', '2026-12-31']])
    expect(buildTrackerRows(fixture({ ...undated, today: '2027-01-31' }))).toEqual([])
  })

  it('keeps a close made before the contract had legs on leg 1', () => {
    const closed = new Map([['c:k1|none', state('c:k1|none', { closed_reason: 'No SS needed', closed_at: '2026-12-20T01:00:00Z' })]])
    const rows = buildBaseRows(fixture({ state: closed, legs: [leg('l1', { etd: '2027-01-05' }), leg('l2', { etd: '2027-01-12' })] }))
    expect(rows.map(r => [r.rowKey, r.finished, r.finishedOn])).toEqual([['c:k1|l1', 'closed', '2026-12-19'], ['c:k1|l2', null, null]])
    expect(rows.map(r => r.legacyRowKeys)).toEqual([['c:k1|none', 'n:cl1:4500012345|none', 'n:cl1:43163/26|none'], []])
  })

  it('keeps a reopen made while the contract was known by number only', () => {
    const linked = pss({ id: 'p1', qc_client_contract_nr: null, buyer_contract_nr: 'PO-1', created_at: '2026-11-20T12:00:00Z' })
    const early = pss({ id: 'p0', contract_id: null, qc_client_contract_nr: null, buyer_contract_nr: 'PO-1', created_at: '2026-11-02T12:00:00Z' })
    const base = { pss: [early, linked], certs: certMap(cert('p0')), legs: [leg('l1', { etd_actual: '2026-12-12' })] }
    const [sailedRow] = buildBaseRows(fixture(base))
    expect(sailedRow).toMatchObject({
      rowKey: 'c:k1|l1', finished: 'sailed_without_ss', legacyRowKeys: ['c:k1|none', 'n:cl1:PO-1|none', 'n:cl1:43163/26|none'],
    })
    const kept = new Map([['n:cl1:PO-1|none', state('n:cl1:PO-1|none', { kept_open_at: '2026-12-15T12:00:00Z' })]])
    expect(buildBaseRows(fixture({ ...base, state: kept }))[0].finished).toBeNull()
  })

  it('finishes as closed when the row was closed by hand', () => {
    const closed = new Map([['c:k1|none', state('c:k1|none', { closed_reason: 'No SS needed', closed_at: '2026-12-20T01:00:00Z' })]])
    const [row] = buildBaseRows(fixture({ state: closed }))
    expect(row.finished).toBe('closed')
    expect(row.finishedOn).toBe('2026-12-19')
  })

  it('does not auto-finish a kept-open row', () => {
    const legs = [leg('l1', { etd_actual: '2026-12-12' })]
    const kept = new Map([['c:k1|l1', state('c:k1|l1', { kept_open_at: '2026-12-18T12:00:00Z' })]])
    expect(buildBaseRows(fixture({ legs, state: kept }))[0].finished).toBeNull()
    expect(buildBaseRows(fixture({ legs, state: kept, ss: [ss('s1')] }))[0].finished).toBe('received')
  })

  it('finishes a no-leg row 60 days after its ship month as no_ss_received', () => {
    const noSys = { pss: [pss({ contract_id: null, shipment_month: '2026-11' })], contracts: new Map() }
    const [done] = buildBaseRows(fixture({ ...noSys, today: '2027-01-30' }))
    expect(done.finished).toBe('no_ss_received')
    expect(done.finishedOn).toBe('2027-01-29')
    expect(buildBaseRows(fixture({ ...noSys, today: '2027-01-29' }))[0].finished).toBeNull()
    // a sys contract without legs uses its shipment period
    const noLegs = fixture({ contracts: byId(contract({ shipment_period_start: '2026-11-01' })), today: '2027-01-30' })
    expect(buildBaseRows(noLegs)[0]).toMatchObject({ shipmentId: null, finished: 'no_ss_received', finishedOn: '2027-01-29' })
  })

  it('finishes as contract_cancelled when the sys contract is cancelled', () => {
    const [row] = buildBaseRows(fixture({
      contracts: byId(contract({ cancelled_at: '2026-12-10T15:00:00Z' })),
      legs: [leg('l1', { etd_actual: '2026-12-12' })],
    }))
    expect(row.finished).toBe('contract_cancelled')
    expect(row.finishedOn).toBe('2026-12-10')
  })

  it('drops a cancelled sys leg: no row, not in the leg count, and an SS without a container goes to the live leg', () => {
    const legs = [
      leg('l1', { etd: '2026-12-20', load_status: 'cancelled', container_numbers: ['MSKU1111111'] }), // washed out
      leg('l2', { etd: '2027-01-05', vessel_name: 'MSC Anna' }),
      leg('l3', { etd: '2027-01-12' }),
    ]
    const rows = buildBaseRows(fixture({ legs, ss: [ss('s1', { container_nr: null })] }))
    expect(rows.map(r => [r.rowKey, r.legIndex, r.legCount, r.ssReceived, r.finished])).toEqual([
      ['c:k1|l2', 1, 2, 1, 'received'],
      ['c:k1|l3', 2, 2, 0, null],
    ])
    expect(rows[1].otherLegs).toEqual([{ rowKey: 'c:k1|l2', legIndex: 1, etd: '2027-01-05', vessel: 'MSC Anna' }])
    // The earlier keys go to the first live leg.
    expect(rows[0].legacyRowKeys[0]).toBe('c:k1|none')
  })

  it('finishes as leg_cancelled when every sys leg is cancelled, on a day that does not move', () => {
    const legs = [leg('l1', { etd: '2026-12-20', load_status: 'cancelled' }), leg('l2', { load_status: 'cancelled' })]
    const kept = new Map([['c:k1|none', state('c:k1|none', { kept_open_at: '2026-12-18T12:00:00Z' })]])
    for (const today of ['2026-12-21', '2027-01-15']) {
      const rows = buildBaseRows(fixture({ legs, state: kept, today }))
      expect(rows.map(r => [r.rowKey, r.legIndex, r.finished, r.finishedOn])).toEqual([['c:k1|none', null, 'leg_cancelled', '2026-12-31']])
    }
    // An SS that came in still counts first; a cancelled contract says so first.
    expect(buildBaseRows(fixture({ legs, ss: [ss('s1')] }))[0].finished).toBe('received')
    const cancelled = byId(contract({ cancelled_at: '2026-12-10T15:00:00Z' }))
    expect(buildBaseRows(fixture({ legs, contracts: cancelled }))[0].finished).toBe('contract_cancelled')
    // An untracked client's ss_required leg that was cancelled brings no row.
    expect(buildBaseRows(fixture({
      trackedClientLabs: new Set(), legs: [leg('l1', { ss_required: true, load_status: 'cancelled' })],
    }))).toEqual([])
  })

  it('puts firstLeg on the first leg that is still open', () => {
    const legs = [leg('l1', { etd: '2026-12-01', etd_actual: '2026-12-02' }), leg('l2', { etd: '2027-01-05' }), leg('l3', { etd: '2027-01-20' })]
    expect(buildBaseRows(fixture({ legs })).map(r => r.firstLeg)).toEqual([false, true, false])
    const allSailed = legs.map(l => ({ ...l, etd_actual: '2026-12-02' }))
    expect(buildBaseRows(fixture({ legs: allSailed })).map(r => r.firstLeg)).toEqual([true, false, false])
    expect(buildBaseRows(fixture())[0].firstLeg).toBe(true)
  })

  it('fills display fields from sys first, then the PSS', () => {
    const contracts = byId(contract({
      contract_number: '43163/26', buyer_reference: 'PO-88', seller_reference: 'CX-12', quality_description: 'NY2 FC',
      volume_bags: 640, shipment_period_start: '2027-01-01', shipper_id: 'tbi', seller_id: 'se1',
    }))
    const legs = [leg('l1', {
      etd: '2027-01-08', vessel_name: 'MSC Anna', booking_number: 'BK1', transport_milestone: 'empty_to_shipper',
      transport_milestone_at: '2026-12-20T13:00:00Z', container_numbers: ['MSKU1111111'],
    })]
    const logisticsAsks = [
      { shipment_id: 'l1', requested_at: '2026-12-01T12:00:00Z' }, // 20 days ago: too old
      { shipment_id: 'l1', requested_at: '2026-12-19T12:00:00Z' },
      { shipment_id: 'l1', requested_at: '2026-12-15T12:00:00Z' },
      { shipment_id: 'l9', requested_at: '2026-12-20T12:00:00Z' }, // another leg
    ]
    const [row] = buildBaseRows(fixture({ pss: [pss({ wolthers_contract_nr: '99999/26' })], contracts, legs, logisticsAsks }))
    expect(row).toMatchObject({
      contractLabel: '43163/26', clientId: 'cl1', clientName: 'Ahold', clientRef: 'PO-88', sellerRef: 'CX-12',
      quality: 'NY2 FC', bags: 320, shipperId: 'se1', shipperName: 'Atlantica', shipMonth: '2027-01',
      vessel: 'MSC Anna', etd: '2027-01-08', etdActual: false, booking: 'BK1', milestone: 'Empty container at shipper',
      milestoneAt: '2026-12-20T13:00:00Z', logisticsAskedOn: '2026-12-19T12:00:00Z', laboratoryId: 'lab1', pssSampleId: 'p1',
    })

    const [qcOnly] = buildBaseRows(fixture({ pss: [pss({ contract_id: null, shipment_month: 'Dec/26', bag_count: null })], contracts: new Map() }))
    expect(qcOnly).toMatchObject({
      contractLabel: '43163/26', clientRef: '4500012345', sellerRef: 'S-77', quality: 'Brazil NY 2/3 17/18 fine cup',
      bags: null, shipperId: 'sh1', shipperName: 'Cooxupe', shipMonth: 'Dec/26', vessel: null, etd: null,
      etdActual: false, milestone: null, logisticsAskedOn: null, linkedToSys: false, containerNumbers: [], otherLegs: [],
    })
    const [noWolthersNr] = buildBaseRows(fixture({ pss: [pss({ contract_id: null, wolthers_contract_nr: null })], contracts: new Map() }))
    expect(noWolthersNr.contractLabel).toBe('4500012345')
  })

  it('names the quality from the PSS quality name when neither the contract nor the PSS describes it', () => {
    const noSys = { contracts: new Map<string, ContractIn>() }
    const [named] = buildBaseRows(fixture({
      ...noSys, pss: [pss({ contract_id: null, quality_description: null, quality_name: 'Dunkin Brazil Espresso' })],
    }))
    expect(named.quality).toBe('Dunkin Brazil Espresso')

    const [described] = buildBaseRows(fixture({ ...noSys, pss: [pss({ contract_id: null, quality_name: 'Dunkin Brazil Espresso' })] }))
    expect(described.quality).toBe('Brazil NY 2/3 17/18 fine cup')

    const [blank] = buildBaseRows(fixture({ ...noSys, pss: [pss({ contract_id: null, quality_description: null, quality_name: '  ' })] }))
    expect(blank.quality).toBeNull()
  })

  it('never puts a tracking number on a row', () => {
    const leakyPss = { ...pss(), tracking_number: 'SAN-01234/26' } as PssIn
    const leakySs = { ...ss('s1'), tracking_number: 'SAN-01235/26' } as SsIn
    const rows = buildBaseRows(fixture({ pss: [leakyPss], ss: [leakySs], legs: [leg('l1')] }))
    expect(rows).toHaveLength(1)
    const json = JSON.stringify(rows)
    expect(json).not.toContain('tracking_number')
    expect(json).not.toMatch(/SAN-\d/)
  })
})
