import { describe, expect, it } from 'vitest'
import {
  certMapOf, contractNumbersOf, lastCuppedOf, legContainersOf, loadTrackerInput, loadTrackerRows, numberFilterOf,
  priorSellerEmailsOf, toLegIn, toPssIn, type RawCert, type RawEmail, type RawLeg,
} from './load'

type Row = Record<string, any>

/**
 * A PostgREST stand-in for the filters the loader uses. A select returns only its columns and embeds
 * (as PostgREST does), so a column the loader leaves out of a select is absent; every select is recorded.
 * An embed (`alias:table!hint(...)`) returns the row's value under its alias, else its table name, as stored.
 */
function fakeDb(tables: Record<string, Row[]>) {
  const selects: { table: string; cols: string }[] = []
  const read = (row: Row, col: string) => (col.includes('->>') ? row[col.split('->>')[0]]?.[col.split('->>')[1]] : row[col])
  /** The top-level items of a select: commas inside an embed's brackets do not split. */
  const items = (cols: string): string[] => {
    const out: string[] = []
    let depth = 0
    let item = ''
    for (const ch of cols) {
      if (ch === ',' && depth === 0) { out.push(item.trim()); item = ''; continue }
      if (ch === '(') depth++
      if (ch === ')') depth--
      item += ch
    }
    return [...out, item.trim()].filter(Boolean)
  }
  const keyOf = (item: string) => item.split('(')[0].split(':')[0].split('!')[0].trim()
  const project = (row: Row, cols: string): Row =>
    Object.fromEntries(items(cols).map(keyOf).map(key => [key, row[key] ?? null]))
  /** `col.in.("a","b"),col2.in.(...)`: any term matches. */
  const orTerms = (expr: string) => [...expr.matchAll(/(\w+)\.in\.\(([^)]*)\)/g)].map(([, col, list]) => ({
    col, values: [...list.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\(.)/g, '$1')),
  }))
  const db: any = {
    selects,
    from(table: string) {
      const tests: ((r: Row) => boolean)[] = []
      let cols = ''
      let range: [number, number] = [0, Infinity]
      const chain: any = {
        select(c: string) { cols = c; selects.push({ table, cols: c }); return chain },
        eq(col: string, v: unknown) { tests.push(r => read(r, col) === v); return chain },
        is(col: string, v: unknown) { tests.push(r => (v === null ? read(r, col) == null : read(r, col) === v)); return chain },
        not(col: string, op: string, v: unknown) {
          if (op !== 'is') throw new Error(`fake: not.${op}`)
          tests.push(r => (v === null ? read(r, col) != null : read(r, col) !== v))
          return chain
        },
        in(col: string, values: unknown[]) { tests.push(r => values.includes(read(r, col))); return chain },
        gte(col: string, v: string) { tests.push(r => read(r, col) != null && String(read(r, col)) >= v); return chain },
        or(expr: string) {
          const terms = orTerms(expr)
          tests.push(r => terms.some(t => t.values.includes(r[t.col])))
          return chain
        },
        order() { return chain },
        range(from: number, to: number) { range = [from, to]; return chain },
        then(ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) {
          const rows = (tables[table] ?? []).filter(r => tests.every(t => t(r))).slice(range[0], range[1] + 1)
          return Promise.resolve({ data: rows.map(r => project(r, cols)), error: null }).then(ok, fail)
        },
      }
      return chain
    },
  }
  return db
}

const pssRow = (id: string, over: Row = {}): Row => ({
  id, tracking_number: `SAN-0${id.length}234/26`, sample_type: 'pss', deleted_at: null, laboratory_id: 'lab-santos',
  contract_id: 'k1', client_id: 'cl1', seller_id: 'se1', exporter_id: 'sh1', buyer_contract_nr: null,
  qc_client_contract_nr: '4500012345', wolthers_contract_nr: '43163/26', seller_contract_nr: 'S-77',
  quality_description: 'Brazil NY 2/3', bag_count: 320, container_count: 1, shipment_month: null,
  created_at: '2026-11-03T12:00:00Z', seller_requests: null, ...over,
})
const ssRow = (id: string, over: Row = {}): Row => ({
  id, tracking_number: 'SAN-09999/26', sample_type: 'ss', deleted_at: null, contract_id: null, client_id: 'cl1',
  linked_pss_sample_id: null, buyer_contract_nr: null, qc_client_contract_nr: null, wolthers_contract_nr: null,
  container_nr: null, created_at: '2026-12-10T12:00:00Z', ...over,
})
const certRow = (sample_id: string, over: Row = {}): Row => ({
  sample_id, certificate_number: `SAG-${sample_id}/26`, is_rejected: false, issued_at: '2026-11-10T14:00:00Z',
  compliance_violations: null, override_comment: null, status: 'issued', is_latest: true, voided_at: null, ...over,
})

function tables(): Record<string, Row[]> {
  return {
    certificates: [
      certRow('p1'),
      certRow('p0', { is_rejected: true, issued_at: '2026-11-05T10:00:00Z', compliance_violations: ['Moisture 13.1% (max 12.5%)'] }),
      certRow('pX', { issued_at: '2026-11-12T10:00:00Z' }),          // another lab
      certRow('pOld', { issued_at: '2026-10-20T10:00:00Z' }),        // before the launch
      certRow('pDraft', { status: 'draft' }),                         // pre-certificate on standby
      certRow('pRevised', { is_latest: false }),                      // an older version
      certRow('s1', { certificate_number: 'SAN-00810/26' }),          // legacy: certified under the lab number
      certRow('p5'),                                                  // a second client, so cl2 is a seed client
    ],
    samples: [
      pssRow('p1', { seller_requests: { buyer_sample: null, stuffing: true, ss_per_container: true, set_by: null, set_at: null } }),
      pssRow('p0', { laboratory_id: 'lab-bue', created_at: '2026-11-01T12:00:00Z' }),
      pssRow('p2', { contract_id: null, buyer_contract_nr: '4500012345', qc_client_contract_nr: null, wolthers_contract_nr: null }),
      pssRow('pGone', { deleted_at: '2026-11-20T00:00:00Z' }),
      pssRow('pX', { laboratory_id: 'lab-bue', contract_id: 'k9', qc_client_contract_nr: 'X-1', wolthers_contract_nr: 'X-1' }),
      pssRow('pOld', { contract_id: 'k8', qc_client_contract_nr: 'OLD-1', wolthers_contract_nr: 'OLD-1' }),
      pssRow('pDraft', { contract_id: 'k7', qc_client_contract_nr: 'D-1', wolthers_contract_nr: 'D-1' }),
      pssRow('pRevised', { contract_id: 'k6', qc_client_contract_nr: 'R-1', wolthers_contract_nr: 'R-1' }),
      pssRow('p5', { client_id: 'cl2', contract_id: 'k5', qc_client_contract_nr: 'Z-1', wolthers_contract_nr: 'Z-1' }),
      // cl2 is a seed client and 4500012345 a seed number, but cl1's: not this contract
      pssRow('pOtherClient', { client_id: 'cl2', contract_id: null }),
      ssRow('s1', { linked_pss_sample_id: 'p1', container_nr: 'MSCU1234567' }),
      ssRow('s2', { contract_id: 'k1' }),
      ssRow('s3', { qc_client_contract_nr: '4500012345' }),
      ssRow('sOther', { contract_id: 'k9' }),
    ],
    cupping_scores: [
      { sample_id: 'p1', created_at: '2026-11-08T12:00:00Z' },
      { sample_id: 'p1', created_at: '2026-11-09T12:00:00Z' },
    ],
    contracts: [{
      id: 'k1', contract_number: '43163/26', buyer_reference: '4500012345', seller_reference: null, quality_description: null,
      volume_bags: 320, shipment_period_start: '2026-12-01', cancelled_at: null, shipper_id: 'sh1', seller_id: 'se1', price: 1,
    }],
    shipments: [{
      id: 'leg1', contract_id: 'k1', vessel_name: 'MSC Anna', booking_number: 'BK1', etd: '2026-12-28', etd_actual: null,
      transport_milestone: null, transport_milestone_at: null, load_status: null, ss_required: true,
      container_numbers: ['MSBU1480571/MSNU2310535', ' '],
      shipment_containers: [{ container: { container_number: 'MSBU1480571/MSNU2310535' } }, { container: { container_number: 'TGHU0000001' } }],
    }],
    shipment_status_requests: [
      { shipment_id: 'leg1', requested_at: '2026-12-15T12:00:00Z' },
      { shipment_id: 'leg1', requested_at: '2026-11-01T12:00:00Z' },
    ],
    qc_client_settings: [
      { company_id: 'cl1', laboratory_id: 'lab-santos', track_ss: true },
      { company_id: 'cl2', laboratory_id: 'lab-santos', track_ss: false },
    ],
    companies: [
      { id: 'cl1', name: 'Koninklijke Ahold Delhaize N.V.', fantasy_name: 'Ahold' },
      { id: 'sh1', name: 'Cooxupe Cooperativa', fantasy_name: null },
    ],
    ss_tracker_rows: [{
      row_key: 'c:k1|leg1', contract_key: 'c:k1', stuffing_date: '2026-12-20', stuffing_time: null, stuffing_place: null,
      stuffing_source: 'typed', confirmed_by: 'u1', confirmed_at: '2026-12-18T12:00:00Z', next_step: null,
      closed_reason: null, closed_at: null, kept_open_at: null,
    }],
    ss_requests: [{
      row_key: 'c:k1|leg1', contract_key: 'c:k1', kind: 'stuffing', nth: 2, sent_at: '2026-12-16T12:00:00Z',
      sent_by: 'u1', to_recipients: ['shipper@example.com'], sandbox: false, subject: 'x',
    }],
    profiles: [{ id: 'u1', full_name: 'Anderson Silva' }, { id: 'u2', full_name: 'Maria Souza' }, { id: 'u3', full_name: 'Nobody Here' }],
    // Changes on the row: under its own key, under the earlier keys it had (no legs yet; p2's number key),
    // and one of another contract. u2 is known from a change only.
    ss_events: [
      { id: 'e1', row_key: 'c:k1|leg1', kind: 'stuffing_set', payload: { date: '2026-12-20', time: null, place: 'Armazem 3' }, actor: 'u1', at: '2026-12-18T12:00:00Z' },
      { id: 'e2', row_key: 'c:k1|none', kind: 'next_set', payload: { next: 'collect' }, actor: 'u2', at: '2026-12-17T12:00:00Z' },
      { id: 'e3', row_key: 'n:cl1:4500012345|none', kind: 'ss_matched', payload: { ssSampleId: 's3' }, actor: null, at: '2026-12-16T12:00:00Z' },
      { id: 'e4', row_key: 'c:k9|none', kind: 'reopened', payload: {}, actor: 'u3', at: '2026-12-19T12:00:00Z' },
    ],
    email_messages: [
      { status: 'sent', sent_at: '2026-11-10T15:00:00Z', to_recipients: [{ email: 'seller@example.com' }], metadata: { source: 'batch_approval', side: 'seller', sample_id: 'p1', sandbox: false } },
      { status: 'sent', sent_at: '2026-11-10T15:01:00Z', to_recipients: [{ email: 'test@example.com' }], metadata: { source: 'batch_approval', side: 'seller', sample_id: 'p1', sandbox: true } },
      { status: 'sent', sent_at: '2026-11-10T15:02:00Z', to_recipients: [{ email: 'client@example.com' }], metadata: { source: 'batch_approval', side: 'client', sample_id: 'p1' } },
    ],
  }
}

describe('loadTrackerInput', () => {
  it("reads the lab's approved PSS since the launch, their contracts' history from any lab, and their SS", async () => {
    const db = fakeDb(tables())
    const input = await loadTrackerInput(db, { labId: 'lab-santos', confined: false, today: '2026-12-21' })

    expect(input.pss.map(p => p.id).sort()).toEqual(['p0', 'p1', 'p2', 'p5'])
    expect(input.pss.find(p => p.id === 'p1')!.seller_requests).toEqual({ stuffing: true, ssPerContainer: true })
    expect(input.ss.map(s => s.id).sort()).toEqual(['s1', 's2', 's3'])
    expect([...input.certs.keys()].sort()).toEqual(['p0', 'p1', 'p5', 's1'])
    expect(input.certs.get('p0')!.violations).toEqual(['Moisture 13.1% (max 12.5%)'])
    expect(input.certs.get('s1')!.certificate_number).toBeNull()
    expect(input.cuppedOn.get('p1')).toBe('2026-11-09T12:00:00Z')
    expect([...input.contracts.keys()]).toEqual(['k1'])
    expect(input.legs).toEqual([expect.objectContaining({ id: 'leg1', ss_required: true, container_numbers: ['MSBU1480571/MSNU2310535', 'TGHU0000001'] })])
    expect(input.logisticsAsks).toEqual([{ shipment_id: 'leg1', requested_at: '2026-12-15T12:00:00Z' }])
    expect(input.trackedClientLabs).toEqual(new Set(['cl1|lab-santos']))
    expect(input.companyName('cl1')).toBe('Ahold')
    expect(input.companyName('sh1')).toBe('Cooxupe Cooperativa')
    expect(input.companyName(null)).toBe('')
    expect(input.state.get('c:k1|leg1')).toMatchObject({ stuffing_date: '2026-12-20', confirmed_by_name: 'Anderson Silva' })
    expect(input.requests).toEqual([expect.objectContaining({ row_key: 'c:k1|leg1', nth: 2, sent_by_name: 'Anderson Silva', sandbox: false })])
    expect(input.priorSellerEmails).toEqual([{ sample_id: 'p1', sent_at: '2026-11-10T15:00:00Z', to: ['seller@example.com'] }])
  })

  it("names the quality as QC Samples does: the sample's quality name, else its client quality's", async () => {
    const t = tables()
    t.samples = t.samples.map(r => {
      if (r.id === 'p1') return { ...r, quality_description: null, quality_name: null, quality_spec: { custom_name: 'Dunkin Brazil Espresso' } }
      if (r.id === 'p2') return { ...r, quality_description: null, quality_name: ' Brazil Fine Cup ', quality_spec: { custom_name: 'Other' } }
      return r
    })
    const input = await loadTrackerInput(fakeDb(t), { labId: 'lab-santos', confined: false, today: '2026-12-21' })
    const byId = (id: string) => input.pss.find(p => p.id === id)!

    expect(byId('p1').quality_name).toBe('Dunkin Brazil Espresso')
    expect(byId('p2').quality_name).toBe('Brazil Fine Cup')
    expect(byId('p0').quality_name).toBeNull()
    expect(byId('p1')).not.toHaveProperty('quality_spec')
  })

  it('without a lab, seeds every lab', async () => {
    const input = await loadTrackerInput(fakeDb(tables()), { labId: null, confined: false, today: '2026-12-21' })
    expect(input.pss.map(p => p.id).sort()).toEqual(['p0', 'p1', 'p2', 'p5', 'pX'])
    expect(input.ss.map(s => s.id).sort()).toEqual(['s1', 's2', 's3', 'sOther'])
  })

  it('never selects the internal sample number, nor * on samples', async () => {
    const db = fakeDb(tables())
    const rows = await loadTrackerRows(db, { labId: 'lab-santos', confined: false, today: '2026-12-21' })
    expect(rows.map(r => r.rowKey)).toEqual(['c:k1|leg1'])
    for (const { table, cols } of db.selects) {
      expect(cols).not.toContain('tracking_number')
      if (table === 'samples') expect(cols).not.toContain('*')
    }
    expect(JSON.stringify(rows)).not.toMatch(/SAN-\d/)
    expect(JSON.stringify(rows)).not.toContain('tracking_number')
  })
})

// A Buenaventura contract (kB) that Santos sampled too: a rejected Santos PSS on the contract, a rejected
// Santos PSS joined by number, and three Santos SS (by link, contract and number). Buenaventura has its approved PSS and one SS.
function sharedContractTables(): Record<string, Row[]> {
  const onKb = { client_id: 'cl3', contract_id: 'kB', qc_client_contract_nr: 'B-1', wolthers_contract_nr: 'B-1' }
  return {
    certificates: [
      certRow('pB1', { certificate_number: 'BU-000101/26', issued_at: '2026-11-20T14:00:00Z' }),
      certRow('pB0', { certificate_number: 'R-SAG-099001/26', is_rejected: true, issued_at: '2026-11-12T14:00:00Z', override_comment: 'Santos cupper: phenolic' }),
      certRow('pB2', { certificate_number: 'R-SAG-099002/26', is_rejected: true, issued_at: '2026-11-13T14:00:00Z', compliance_violations: ['Santos moisture 13.0%'] }),
      certRow('sB1', { certificate_number: 'SAG-099003/26' }),
      certRow('sB3', { certificate_number: 'BU-000102/26' }),
    ],
    samples: [
      pssRow('pB1', { ...onKb, laboratory_id: 'lab-bue', created_at: '2026-11-15T12:00:00Z' }),
      pssRow('pB0', { ...onKb, laboratory_id: 'lab-santos', created_at: '2026-11-10T12:00:00Z' }),
      pssRow('pB2', {
        ...onKb, contract_id: null, buyer_contract_nr: 'B-1', qc_client_contract_nr: null, wolthers_contract_nr: null,
        laboratory_id: 'lab-santos', created_at: '2026-11-11T12:00:00Z',
      }),
      ssRow('sB1', { client_id: 'cl3', laboratory_id: 'lab-santos', linked_pss_sample_id: 'pB1', container_nr: 'MSCU1111111' }),
      ssRow('sB2', { client_id: 'cl3', laboratory_id: 'lab-santos', contract_id: 'kB' }),
      ssRow('sB3', { client_id: 'cl3', laboratory_id: 'lab-bue', linked_pss_sample_id: 'pB1', container_nr: 'MSCU2222222' }),
      ssRow('sB4', { client_id: 'cl3', laboratory_id: 'lab-santos', buyer_contract_nr: 'B-1' }),
    ],
    cupping_scores: [
      { sample_id: 'pB0', created_at: '2026-11-11T09:00:00Z' },
      { sample_id: 'pB1', created_at: '2026-11-19T09:00:00Z' },
    ],
    contracts: [{
      id: 'kB', contract_number: 'B-1', buyer_reference: null, seller_reference: null, quality_description: null,
      volume_bags: 275, shipment_period_start: '2026-12-01', cancelled_at: null, shipper_id: null, seller_id: null,
    }],
    qc_client_settings: [{ company_id: 'cl3', laboratory_id: 'lab-bue', track_ss: true }],
  }
}

describe('the change history', () => {
  it('reads the changes under the row\'s own and earlier keys, with who made them', async () => {
    const db = fakeDb(tables())
    const rows = await loadTrackerRows(db, { labId: 'lab-santos', confined: false, today: '2026-12-21' })
    expect(rows.map(r => r.rowKey)).toEqual(['c:k1|leg1'])
    expect(rows[0].events).toEqual([
      { kind: 'stuffing_set', date: '2026-12-20', time: null, place: 'Armazem 3', at: '2026-12-18T12:00:00Z', byName: 'Anderson Silva' },
      { kind: 'next_set', next: 'collect', at: '2026-12-17T12:00:00Z', byName: 'Maria Souza' },
      { kind: 'ss_matched', at: '2026-12-16T12:00:00Z', byName: null },
    ])
    expect(db.selects.filter((s: { table: string }) => s.table === 'ss_events').map((s: { cols: string }) => s.cols))
      .toEqual(['row_key, kind, payload, actor, at'])
    // Another contract's changers are not looked up.
    expect(JSON.stringify(rows)).not.toContain('Nobody Here')
  })
})

// One approved Santos PSS whose stuffing date, two requests and one change were saved under `saved`, a key
// its contract had before: the PSS now carries other numbers, or is linked to sys.
function identityTables(pss: Row, saved: string): Record<string, Row[]> {
  const contractKey = saved.slice(0, saved.lastIndexOf('|'))
  const request = (nth: number, sent_at: string): Row => ({
    row_key: saved, contract_key: contractKey, kind: 'stuffing', nth, sent_at, sent_by: 'u1',
    to_recipients: ['shipper@example.com'], sandbox: false,
  })
  return {
    certificates: [certRow('p1')],
    samples: [pss],
    contracts: tables().contracts,
    shipments: tables().shipments,
    qc_client_settings: [{ company_id: 'cl1', laboratory_id: 'lab-santos', track_ss: true }],
    ss_tracker_rows: [{
      row_key: saved, contract_key: contractKey, stuffing_date: '2026-12-28', stuffing_time: null, stuffing_place: null,
      stuffing_source: 'typed', confirmed_by: 'u1', confirmed_at: '2026-12-18T12:00:00Z', next_step: null,
      closed_reason: null, closed_at: null, kept_open_at: null,
    }],
    ss_requests: [request(1, '2026-12-10T12:00:00Z'), request(2, '2026-12-15T12:00:00Z')],
    ss_events: [
      { id: 'e1', row_key: saved, kind: 'stuffing_set', payload: { date: '2026-12-28' }, actor: 'u1', at: '2026-12-18T12:00:00Z' },
    ],
    profiles: [{ id: 'u1', full_name: 'Anderson Silva' }],
  }
}

describe('row identity', () => {
  const opts = { labId: 'lab-santos', confined: false, today: '2026-12-21' }
  const expectKept = (row: any, saved: string) => {
    expect(row).toMatchObject({ stateKey: saved, stuffing: { date: '2026-12-28', confirmedByName: 'Anderson Silva' } })
    expect(row.requests.map((r: { nth: number }) => r.nth)).toEqual([2, 1])
    expect(row.nextNth.stuffing).toBe(3)
    expect(row.events).toEqual([{ kind: 'stuffing_set', date: '2026-12-28', time: null, place: null, at: '2026-12-18T12:00:00Z', byName: 'Anderson Silva' }])
  }

  it('reads what a contract-less PSS saved under its Wolthers nr after a buyer nr was added', async () => {
    const pss = pssRow('p1', { contract_id: null, buyer_contract_nr: 'PO-9', qc_client_contract_nr: null, wolthers_contract_nr: 'W-55' })
    const rows = await loadTrackerRows(fakeDb(identityTables(pss, 'n:cl1:W-55|none')), opts)
    expect(rows.map(r => r.rowKey)).toEqual(['n:cl1:PO-9|none'])
    expectKept(rows[0], 'n:cl1:W-55|none')
  })

  it('reads what a PSS saved under its buyer nr before it was linked to its sys contract', async () => {
    const pss = pssRow('p1', { buyer_contract_nr: 'PO-7', qc_client_contract_nr: null })
    const db = fakeDb(identityTables(pss, 'n:cl1:PO-7|none'))
    const rows = await loadTrackerRows(db, opts)
    expect(rows.map(r => r.rowKey)).toEqual(['c:k1|leg1'])
    expectKept(rows[0], 'n:cl1:PO-7|none')
    expect(JSON.stringify(rows)).not.toMatch(/SAN-\d/)
  })
})

describe('the cupped date', () => {
  it('is read from the lab unit for a sibling contract row', async () => {
    const t = tables()
    t.samples = t.samples.map(r => (r.id === 'p1' ? { ...r, lab_source_sample_id: 'p1-lab' } : r))
    t.cupping_scores = [
      { sample_id: 'p1-lab', created_at: '2026-11-08T12:00:00Z' },
      { sample_id: 'p1-lab', created_at: '2026-11-09T18:00:00Z' },
      { sample_id: 'p1', created_at: '2026-11-01T12:00:00Z' }, // never on a sibling: not read
    ]
    const db = fakeDb(t)
    const input = await loadTrackerInput(db, { labId: 'lab-santos', confined: false, today: '2026-12-21' })
    expect(input.cuppedOn.get('p1')).toBe('2026-11-09T18:00:00Z')
    const rows = await loadTrackerRows(fakeDb(t), { labId: 'lab-santos', confined: false, today: '2026-12-21' })
    expect(rows[0].pss.find(p => p.certificateNumber === 'SAG-p1/26')?.cuppedOn).toBe('2026-11-09T18:00:00Z')
  })
})

describe('a caller confined to one lab', () => {
  const SANTOS_ONLY = ['R-SAG-099001/26', 'R-SAG-099002/26', 'SAG-099003/26', 'Santos cupper', 'Santos moisture']

  it("reads none of another lab's samples, not even on a shared contract", async () => {
    const opts = { labId: 'lab-bue', confined: true, today: '2026-12-21' }
    const input = await loadTrackerInput(fakeDb(sharedContractTables()), opts)
    expect(input.pss.map(p => p.id)).toEqual(['pB1'])
    expect(input.ss.map(s => s.id)).toEqual(['sB3'])
    expect([...input.certs.keys()].sort()).toEqual(['pB1', 'sB3'])
    expect([...input.cuppedOn.keys()]).toEqual(['pB1'])

    const rows = await loadTrackerRows(fakeDb(sharedContractTables()), opts)
    expect(rows).toHaveLength(1)
    expect(rows[0].pss.map(h => h.certificateNumber)).toEqual(['BU-000101/26'])
    const json = JSON.stringify(rows)
    for (const santos of SANTOS_ONLY) expect(json).not.toContain(santos)
  })

  it('HQ looking at that lab keeps the other labs\' history', async () => {
    const opts = { labId: 'lab-bue', confined: false, today: '2026-12-21' }
    const input = await loadTrackerInput(fakeDb(sharedContractTables()), opts)
    expect(input.pss.map(p => p.id).sort()).toEqual(['pB0', 'pB1', 'pB2'])
    expect(input.ss.map(s => s.id).sort()).toEqual(['sB1', 'sB2', 'sB3', 'sB4'])

    const rows = await loadTrackerRows(fakeDb(sharedContractTables()), opts)
    expect(rows).toHaveLength(1)
    expect(rows[0].pss.map(h => h.certificateNumber)).toEqual(['R-SAG-099001/26', 'R-SAG-099002/26', 'BU-000101/26'])
  })

  it('fails closed without a lab', async () => {
    await expect(loadTrackerInput(fakeDb(sharedContractTables()), { labId: null, confined: true, today: '2026-12-21' }))
      .rejects.toThrow(/confined/)
  })
})

describe('load helpers', () => {
  it('merges both container sources raw: trimmed, empties dropped, distinct as written', () => {
    expect(legContainersOf({
      container_numbers: [' MSBU1480571/MSNU2310535 ', '', 'MSKU7654321', 7],
      shipment_containers: [{ container: { container_number: 'MSBU1480571/MSNU2310535' } }, { container: null }, { container: { container_number: 'msku 765432-1' } }],
    })).toEqual(['MSBU1480571/MSNU2310535', 'msku 765432-1', 'MSKU7654321'])
    expect(legContainersOf({ container_numbers: null, shipment_containers: null })).toEqual([])
    expect(legContainersOf({ container_numbers: 'TGHU0000001', shipment_containers: [] })).toEqual(['TGHU0000001'])
  })

  it('a leg without ss_required set is not required', () => {
    const raw = { id: 'l', contract_id: 'k', ss_required: null, container_numbers: null, shipment_containers: null } as unknown as RawLeg
    const leg = toLegIn(raw)
    expect(leg.ss_required).toBe(false)
    expect(leg).not.toHaveProperty('shipment_containers')
  })

  it('maps prior seller emails: real seller approval sends only', () => {
    const m = (metadata: Row, over: Partial<RawEmail> = {}): RawEmail =>
      ({ sent_at: '2026-11-10T15:00:00Z', to_recipients: [{ email: 'a@x.com' }, 'b@x.com', { email: 'a@x.com' }, { name: 'no address' }], metadata, ...over })
    expect(priorSellerEmailsOf([
      m({ source: 'sample_approval', side: 'seller', sample_id: 'p1' }),
      m({ source: 'batch_approval', side: 'seller', sample_id: 'p2', sandbox: true }),
      m({ source: 'batch_approval', side: 'seller', sample_id: 'p3', sandbox: 'true' }),
      m({ source: 'batch_approval', side: 'buyer', sample_id: 'p4' }),
      m({ source: 'ss_request', side: 'seller', sample_id: 'p5' }),
      m({ source: 'batch_approval', side: 'seller' }),
      m({ source: 'batch_approval', side: 'seller', sample_id: 'p6' }, { sent_at: null }),
      m({}, { metadata: null }),
    ])).toEqual([{ sample_id: 'p1', sent_at: '2026-11-10T15:00:00Z', to: ['a@x.com', 'b@x.com'] }])
  })

  it('keeps one certificate per sample, the latest, and never a lab number as its number', () => {
    const c = (over: Partial<RawCert>): RawCert => ({
      sample_id: 'p1', certificate_number: 'SAG-011995/26', is_rejected: false, issued_at: '2026-11-10T14:00:00Z',
      compliance_violations: null, override_comment: null, ...over,
    })
    const map = certMapOf([
      c({ certificate_number: 'R-SAG-011990/26', is_rejected: true, issued_at: '2026-11-11T14:00:00Z', override_comment: 'Cupper says no' }),
      c({}),
      c({ sample_id: 'p2', certificate_number: 'R-SAN-00940/26', is_rejected: null }),
      c({ sample_id: null }),
    ])
    expect(map.get('p1')).toEqual({
      sample_id: 'p1', certificate_number: 'R-SAG-011990/26', is_rejected: true, issued_at: '2026-11-11T14:00:00Z',
      violations: ['Status override'],
    })
    expect(map.get('p2')).toMatchObject({ certificate_number: null, is_rejected: false, violations: [] })
    expect(map.size).toBe(2)
  })

  it('keeps the last cupping time per sample', () => {
    expect(lastCuppedOf([
      { sample_id: 'p1', created_at: '2026-11-09T12:00:00Z' },
      { sample_id: 'p1', created_at: '2026-11-08T12:00:00Z' },
      { sample_id: null, created_at: '2026-11-10T12:00:00Z' },
      { sample_id: 'p2', created_at: null },
    ])).toEqual(new Map([['p1', '2026-11-09T12:00:00Z']]))
  })

  it('maps the stored seller ticks; an unreadable value is no ticks', () => {
    const base = pssRow('p1') as any
    expect(toPssIn({ ...base, seller_requests: { buyer_sample: null, stuffing: true, set_by: null, set_at: null } }).seller_requests)
      .toEqual({ stuffing: true, ssPerContainer: false })
    expect(toPssIn({ ...base, seller_requests: { stuffing: 'yes' } }).seller_requests).toBeNull()
    expect(toPssIn({ ...base, seller_requests: null }).seller_requests).toBeNull()
  })

  it('looks contract numbers up as stored and normalized, for rows with a client only', () => {
    expect(contractNumbersOf([
      { client_id: 'cl1', buyer_contract_nr: ' 40994/25', qc_client_contract_nr: 'abc 1', wolthers_contract_nr: '' },
      { client_id: null, buyer_contract_nr: 'NO-CLIENT', qc_client_contract_nr: null, wolthers_contract_nr: null },
    ])).toEqual([' 40994/25', '40994/25', 'abc 1', 'ABC 1'])
  })

  it('quotes every number in the or filter', () => {
    expect(numberFilterOf(['43163/26', 'A,B (1)', 'say "x"'])).toBe(
      'buyer_contract_nr.in.("43163/26","A,B (1)","say \\"x\\""),'
      + 'qc_client_contract_nr.in.("43163/26","A,B (1)","say \\"x\\""),'
      + 'wolthers_contract_nr.in.("43163/26","A,B (1)","say \\"x\\"")',
    )
  })
})
