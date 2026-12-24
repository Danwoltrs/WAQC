import { describe, expect, it } from 'vitest'
import { buildTrackerRows } from './derive'
import { askedCellText, ordinal, stuffingCellText } from './derive-status'
import type { CertIn, ContractIn, EventIn, LegIn, PssIn, RequestIn, StateIn, TrackerInput } from './input'

const NAMES: Record<string, string> = { cl1: 'Ahold', sh1: 'Cooxupe', se1: 'Atlantica' }

const pss = (over: Partial<PssIn> = {}): PssIn => ({
  id: 'p1', contract_id: 'k1', client_id: 'cl1', laboratory_id: 'lab1', seller_id: 'se1', exporter_id: 'sh1',
  buyer_contract_nr: null, qc_client_contract_nr: '4500012345', wolthers_contract_nr: '43163/26', seller_contract_nr: 'S-77',
  quality_description: 'Brazil NY 2/3', bag_count: 320, container_count: 1, shipment_month: null,
  created_at: '2026-11-03T12:00:00Z', seller_requests: null, ...over,
})
const cert = (sample_id: string): CertIn => ({
  sample_id, certificate_number: 'SAG-011995/26', is_rejected: false, issued_at: '2026-11-10T14:00:00Z', violations: [],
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
const event = (over: Partial<EventIn> = {}): EventIn => ({
  row_key: 'c:k1|none', kind: 'reopened', payload: {}, actor_name: 'Anderson', at: '2026-12-19T12:00:00Z', ...over,
})
const request = (over: Partial<RequestIn> = {}): RequestIn => ({
  row_key: 'c:k1|none', kind: 'stuffing', nth: 1, sent_at: '2026-12-17T15:00:00Z', sent_by_name: 'Anderson',
  to_recipients: ['a@shipper.com'], sandbox: false, ...over,
})

function fixture(over: Partial<TrackerInput> = {}): TrackerInput {
  return {
    today: '2026-12-21', pss: [pss()], ss: [], certs: new Map([['p1', cert('p1')]]), cuppedOn: new Map(),
    contracts: new Map([['k1', contract()]]), legs: [], trackedClientLabs: new Set(['cl1|lab1']),
    companyName: id => (id ? NAMES[id] ?? '' : ''),
    state: new Map(), requests: [], priorSellerEmails: [], logisticsAsks: [], events: [],
    ...over,
  }
}
const stateMap = (...list: StateIn[]) => new Map(list.map(s => [s.row_key, s]))
const confirmed = (key: string, over: Partial<StateIn> = {}) =>
  state(key, { stuffing_date: '2026-12-20', confirmed_at: '2026-12-18T12:00:00Z', ...over })
const only = (input: TrackerInput) => buildTrackerRows(input)[0]

describe('ordinal', () => {
  it('writes 1st, 2nd, 3rd, 4th and the teens', () => {
    expect(ordinal(1)).toBe('1st'); expect(ordinal(2)).toBe('2nd'); expect(ordinal(3)).toBe('3rd'); expect(ordinal(4)).toBe('4th')
    expect(ordinal(11)).toBe('11th'); expect(ordinal(12)).toBe('12th'); expect(ordinal(13)).toBe('13th')
    expect(ordinal(21)).toBe('21st'); expect(ordinal(22)).toBe('22nd')
  })
})

describe('the change history', () => {
  it('lists the changes stored under the row\'s own key and its earlier keys, newest first', () => {
    const rows = buildTrackerRows(fixture({
      legs: [leg('l1', { etd: '2026-12-28' }), leg('l2', { etd: '2027-01-05' })],
      events: [
        event({ row_key: 'c:k1|none', kind: 'closed', payload: { reason: ' No SS needed ' }, at: '2026-12-10T12:00:00Z' }),
        event({ row_key: 'c:k1|l1', kind: 'stuffing_set', payload: { date: '2026-12-22', time: '14:00', place: null }, at: '2026-12-18T12:00:00Z', actor_name: null }),
        event({ row_key: 'c:k1|l1', kind: 'next_set', payload: { next: 'send' }, at: '2026-12-19T12:00:00Z' }),
        event({ row_key: 'c:k1|l2', kind: 'reopened', at: '2026-12-20T12:00:00Z' }),
        event({ row_key: 'c:k9|none', kind: 'reopened' }),
      ],
    }))
    expect(rows[0].events).toEqual([
      { kind: 'next_set', next: 'send', at: '2026-12-19T12:00:00Z', byName: 'Anderson' },
      { kind: 'stuffing_set', date: '2026-12-22', time: '14:00', place: null, at: '2026-12-18T12:00:00Z', byName: null },
      { kind: 'closed', reason: 'No SS needed', at: '2026-12-10T12:00:00Z', byName: 'Anderson' },
    ])
    // The earlier key is the first leg's only: the second leg has its own change only.
    expect(rows[1].events).toEqual([{ kind: 'reopened', at: '2026-12-20T12:00:00Z', byName: 'Anderson' }])
  })

  it('keeps no SS identity from a match, and drops what it cannot read', () => {
    const row = only(fixture({
      events: [
        event({ kind: 'ss_matched', payload: { ssSampleId: '0f3c6a52-9a43-4c1e-8d0b-6a1e2f3b4c51' } }),
        event({ kind: 'next_set', payload: { next: 'maybe' }, at: '2026-12-18T12:00:00Z' }),
        event({ kind: 'stuffing_set', payload: null, at: '2026-12-17T12:00:00Z' }),
        event({ kind: 'renamed' as EventIn['kind'], at: '2026-12-16T12:00:00Z' }),
      ],
    }))
    expect(row.events).toEqual([{ kind: 'ss_matched', at: '2026-12-19T12:00:00Z', byName: 'Anderson' }])
  })

  it('a next step set back to none reads as cleared', () => {
    const row = only(fixture({ events: [event({ kind: 'next_set', payload: { next: null } })] }))
    expect(row.events).toEqual([{ kind: 'next_set', next: null, at: '2026-12-19T12:00:00Z', byName: 'Anderson' }])
  })
})

describe('request counting', () => {
  const emails = [{ sample_id: 'p1', sent_at: '2026-11-11T10:00:00Z', to: ['s@seller.com'] }]
  const twoLegs = [leg('l1', { etd: '2026-12-28' }), leg('l2', { etd: '2027-01-05' })]

  it('counts the PSS approval email as stuffing request 1 on the first leg only', () => {
    const rows = buildTrackerRows(fixture({
      legs: twoLegs, pss: [pss({ seller_requests: { stuffing: true } })], priorSellerEmails: emails,
    }))
    expect(rows.map(r => r.nextNth.stuffing)).toEqual([2, 1])
    expect(rows[0].requests).toEqual([
      { kind: 'stuffing', nth: 1, sentAt: '2026-11-11T10:00:00Z', sentByName: null, to: ['s@seller.com'], viaPssEmail: true },
    ])
  })

  it('counts ssPerContainer in the PSS email as send_ss request 1', () => {
    const row = only(fixture({ pss: [pss({ seller_requests: { ssPerContainer: true } })], priorSellerEmails: emails }))
    expect(row.nextNth).toEqual({ stuffing: 1, send_ss: 2 })
  })

  it('uses the earliest email when the PSS was sent several times', () => {
    const row = only(fixture({
      pss: [pss({ seller_requests: { stuffing: true } })],
      priorSellerEmails: [{ sample_id: 'p1', sent_at: '2026-11-20T10:00:00Z', to: ['b@x.com'] }, ...emails],
    }))
    expect(row.requests[0].sentAt).toBe('2026-11-11T10:00:00Z')
  })

  it('ignores sandbox requests when counting', () => {
    const row = only(fixture({ requests: [request({ sandbox: true }), request({ sandbox: true, nth: 2 }), request({ nth: 1 })] }))
    expect(row.nextNth.stuffing).toBe(2)
    expect(row.requests).toHaveLength(1)
  })

  it('lists requests newest first with the PSS email by its date', () => {
    const row = only(fixture({
      pss: [pss({ seller_requests: { stuffing: true } })], priorSellerEmails: emails,
      requests: [request({ nth: 2, sent_at: '2026-12-01T12:00:00Z' }), request({ kind: 'send_ss', sent_at: '2026-12-05T12:00:00Z' })],
    }))
    expect(row.requests.map(r => [r.kind, r.nth, r.viaPssEmail])).toEqual([
      ['send_ss', 1, false], ['stuffing', 2, false], ['stuffing', 1, true],
    ])
  })

  it('finds a request and the confirmed stuffing stored under the legacy key', () => {
    const row = only(fixture({
      legs: [leg('l1', { etd: '2026-12-28' })],
      requests: [request({ row_key: 'c:k1|none' })],
      state: stateMap(confirmed('c:k1|none', { next_step: 'collect' })),
    }))
    expect(row.rowKey).toBe('c:k1|l1')
    expect(row.nextNth.stuffing).toBe(2)
    expect(row.stuffing?.date).toBe('2026-12-20')
    expect(row.stuffing?.source).toBe('typed')
    expect(row.nextStep).toBe('collect')
  })

  it('names the key the row\'s state came from: its own, an earlier one, or none', () => {
    const withLeg = (st: StateIn[]) => only(fixture({ legs: [leg('l1', { etd: '2026-12-28' })], state: stateMap(...st) }))
    expect(withLeg([confirmed('c:k1|none')]).stateKey).toBe('c:k1|none')
    expect(withLeg([confirmed('c:k1|none'), state('c:k1|l1', { next_step: 'send' })]).stateKey).toBe('c:k1|l1')
    expect(withLeg([]).stateKey).toBeNull()
  })
})

describe('tabs', () => {
  const key = 'c:k1|none'
  it('puts rows on the right tab', () => {
    expect(only(fixture()).tab).toBe('ask')
    expect(only(fixture({ requests: [request()] })).tab).toBe('waiting')
    expect(only(fixture({ state: stateMap(confirmed(key)) })).tab).toBe('check')
    expect(only(fixture({ state: stateMap(confirmed(key, { next_step: 'collect' })) })).tab).toBe('pickups')
    expect(only(fixture({ state: stateMap(confirmed(key, { next_step: 'send' })) })).tab).toBe('send')
    expect(only(fixture({ state: stateMap(state(key, { closed_at: '2026-12-19T12:00:00Z', closed_reason: 'Not needed' })) })).tab).toBe('done')
  })

  it('keeps the closed reason on a closed row', () => {
    const row = only(fixture({ state: stateMap(state(key, { closed_at: '2026-12-19T12:00:00Z', closed_reason: 'Not needed' })) }))
    expect(row.closedReason).toBe('Not needed')
  })

  it('does not take a state without a confirmed date as a stuffing date', () => {
    const row = only(fixture({ state: stateMap(state(key, { stuffing_date: '2026-12-20' })) }))
    expect(row.stuffing).toBeNull()
  })
})

describe('cells', () => {
  const key = 'c:k1|none'
  it('shows a confirmed stuffing date with the next step', () => {
    const cell = (next: StateIn['next_step']) => stuffingCellText(only(fixture({ state: stateMap(confirmed(key, { next_step: next })) })))
    expect(cell('collect')).toEqual({ text: '20/12 · collect', tone: 'default' })
    expect(cell('send')).toEqual({ text: '20/12 · send', tone: 'default' })
    expect(cell(null)).toEqual({ text: '20/12 · collect or send?', tone: 'check' })
  })

  it('shows muted text before a stuffing date is known', () => {
    expect(stuffingCellText(only(fixture()))).toEqual({ text: '—', tone: 'muted' })
    const atShipper = only(fixture({
      legs: [leg('l1', { transport_milestone: 'empty_to_shipper', transport_milestone_at: '2026-12-20' })],
    }))
    expect(stuffingCellText(atShipper)).toEqual({ text: 'At shipper 20/12', tone: 'muted' })
  })

  it('shows how long ago the latest stuffing request was sent', () => {
    expect(askedCellText(only(fixture()), '2026-12-21')).toEqual({ text: 'Not asked', urgent: false })
    const row = only(fixture({ requests: [request({ nth: 2 }), request({ kind: 'send_ss', nth: 1, sent_at: '2026-12-20T15:00:00Z' })] }))
    expect(askedCellText(row, '2026-12-21')).toEqual({ text: '2nd · 17/12 (4 d)', urgent: false })
  })

  it('marks the 3rd request urgent', () => {
    const row = only(fixture({ requests: [request({ nth: 3 })] }))
    expect(askedCellText(row, '2026-12-21')).toEqual({ text: '3rd URGENT · 17/12', urgent: true })
  })
})

describe('window and order', () => {
  const key = 'c:k1|none'
  it('keeps Done rows for 30 days only', () => {
    const closed = (at: string) => fixture({ state: stateMap(state(key, { closed_at: at })) })
    expect(buildTrackerRows(closed('2026-11-21T12:00:00Z'))).toHaveLength(1)
    expect(buildTrackerRows(closed('2026-11-20T12:00:00Z'))).toHaveLength(0)
  })

  it('sorts by ship month, then ETD, then contract', () => {
    const rows = buildTrackerRows(fixture({
      pss: [
        pss({ id: 'p1', contract_id: 'k1' }),
        pss({ id: 'p2', contract_id: 'k2', wolthers_contract_nr: '50000/26', qc_client_contract_nr: 'B' }),
        pss({ id: 'p3', contract_id: 'k3', wolthers_contract_nr: '9000/26', qc_client_contract_nr: 'C' }),
        pss({ id: 'p4', contract_id: 'k4', wolthers_contract_nr: '100/26', qc_client_contract_nr: 'D' }),
      ],
      certs: new Map(['p1', 'p2', 'p3', 'p4'].map(id => [id, cert(id)])),
      contracts: new Map([
        ['k1', contract({ id: 'k1', contract_number: '43163/26', shipment_period_start: '2027-01-10' })],
        ['k2', contract({ id: 'k2', contract_number: '50000/26', shipment_period_start: '2026-12-01' })],
        ['k3', contract({ id: 'k3', contract_number: '9000/26', shipment_period_start: '2026-12-01' })],
        ['k4', contract({ id: 'k4', contract_number: '100/26', shipment_period_start: null })],
      ]),
      legs: [leg('l4', { contract_id: 'k4' }), leg('l2', { contract_id: 'k2', etd: '2026-12-30' }), leg('l3', { contract_id: 'k3', etd: '2026-12-30' })],
    }))
    expect(rows.map(r => r.contractLabel)).toEqual(['9000/26', '50000/26', '43163/26', '100/26'])
  })
})

describe('row identity: a row keeps what was saved under a key it had before', () => {
  // Two stuffing requests, a confirmed stuffing date and its change, all saved under `old`.
  const savedUnder = (old: string): Partial<TrackerInput> => ({
    state: stateMap(confirmed(old, { stuffing_date: '2026-12-28', confirmed_by_name: 'Anderson' })),
    requests: [
      request({ row_key: old, nth: 1, sent_at: '2026-12-10T15:00:00Z' }),
      request({ row_key: old, nth: 2, sent_at: '2026-12-15T15:00:00Z' }),
    ],
    events: [event({ row_key: old, kind: 'stuffing_set', payload: { date: '2026-12-28' }, at: '2026-12-18T12:00:00Z' })],
  })
  const kept = (row: ReturnType<typeof only>, old: string) => {
    expect(row.stuffing).toMatchObject({ date: '2026-12-28', confirmedByName: 'Anderson' })
    expect(row.stateKey).toBe(old)
    expect(row.requests.map(r => r.nth)).toEqual([2, 1])
    // The next request is the 3rd: URGENT.
    expect(row.nextNth.stuffing).toBe(3)
    expect(row.events.map(e => e.kind)).toEqual(['stuffing_set'])
  }

  it('a contract-less PSS that gains a buyer nr keeps its stuffing date, history and request count', () => {
    // Registered with the Wolthers nr only (key n:cl1:W-55), the buyer nr PO-9 typed in later.
    const dunkin = pss({ contract_id: null, buyer_contract_nr: 'PO-9', qc_client_contract_nr: null, wolthers_contract_nr: 'W-55' })
    const row = only(fixture({ pss: [dunkin], contracts: new Map(), ...savedUnder('n:cl1:W-55|none') }))
    expect(row.rowKey).toBe('n:cl1:PO-9|none')
    kept(row, 'n:cl1:W-55|none')
    expect(row.tab).toBe('check')
  })

  it('a PSS linked to its sys contract later keeps the same, on its first leg', () => {
    // Known by its buyer nr until the editor linked it to sys contract k1, which has a leg now.
    const linked = pss({ buyer_contract_nr: 'PO-1', qc_client_contract_nr: null })
    const rows = buildTrackerRows(fixture({
      pss: [linked], legs: [leg('l1', { etd: '2027-01-05' }), leg('l2', { etd: '2027-01-12' })], ...savedUnder('n:cl1:PO-1|none'),
    }))
    expect(rows.map(r => r.rowKey)).toEqual(['c:k1|l1', 'c:k1|l2'])
    kept(rows[0], 'n:cl1:PO-1|none')
    expect(rows[1]).toMatchObject({ stuffing: null, stateKey: null, requests: [], events: [] })
  })

  it('a key two contracts could claim is inherited by neither', () => {
    // Two sys contracts of one client both carry QC-client nr 4500012345 (the fixture's default).
    const rows = buildTrackerRows(fixture({
      pss: [pss({ id: 'p1' }), pss({ id: 'p2', contract_id: 'k2', wolthers_contract_nr: '43164/26' })],
      certs: new Map([['p1', cert('p1')], ['p2', cert('p2')]]),
      contracts: new Map([['k1', contract()], ['k2', contract({ id: 'k2', contract_number: '43164/26' })]]),
      ...savedUnder('n:cl1:4500012345|none'),
    }))
    expect(rows.map(r => r.rowKey)).toEqual(['c:k1|none', 'c:k2|none'])
    for (const row of rows) {
      expect(row).toMatchObject({ stuffing: null, stateKey: null, requests: [], events: [], tab: 'ask' })
      expect(row.nextNth.stuffing).toBe(1)
    }
  })
})
