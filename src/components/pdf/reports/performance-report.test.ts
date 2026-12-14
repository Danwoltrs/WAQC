import { describe, it, expect } from 'vitest'
import React from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import '@/components/pdf/certificate/certificate-styles'
import { PerformanceReport } from './performance-report'
import { maskShipper } from '@/lib/report-data'
import type { PerformanceReportData, PerformanceBucket } from '@/lib/reports/performance-data'
import { computeSankeyLayout } from '@/lib/charts/sankey-layout'

// Same short-date formatting PerformanceReport uses internally (uses the
// runner's local TZ via toLocaleString, so the test computes its expectation
// the same way rather than pinning a literal string that would only hold in
// one timezone).
// Flatten every string/number leaf under a node, resolving nested function
// components along the way (react-pdf primitives like View/Text carry a
// plain string `type` — 'VIEW', 'TEXT' — so only actual function components
// like KpiBand/IdentityCard/RegionTable hit that branch). Mirrors the
// pattern in supplier-rating-table.test.ts.
function flattenLeaves(node: unknown): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(flattenLeaves)
  if (typeof node === 'object' && 'type' in (node as Record<string, unknown>)) {
    const { type, props } = node as { type: unknown; props?: { children?: unknown } }
    if (typeof type === 'function') return flattenLeaves((type as (p: unknown) => unknown)(props))
    return flattenLeaves(props?.children)
  }
  return []
}

// Walk the React element tree returned by PerformanceReport — a plain
// function component with no hooks/context, so it's safe to call directly —
// and collect one text token per rendered <Text>, in document order.
function collectTexts(node: unknown): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (Array.isArray(node)) return node.flatMap(collectTexts)
  if (typeof node === 'object' && 'type' in (node as Record<string, unknown>)) {
    const { type, props } = node as { type: unknown; props?: { children?: unknown } }
    if (typeof type === 'function') return collectTexts((type as (p: unknown) => unknown)(props))
    if (type === 'TEXT') {
      const leaves = flattenLeaves(props?.children)
      return leaves.length > 0 ? [leaves.join('')] : []
    }
    return collectTexts(props?.children)
  }
  return []
}

const bucket = (over: Partial<PerformanceBucket> = {}): PerformanceBucket => ({
  totals: {
    evaluated: 3, approved: 2, rejected: 1, rejectionRate: 33,
    bagsApproved: 666, mtApproved: 40.0, bagsRejected: 333, mtRejected: 20.0,
    contracts: 2, fcl: 1,
  },
  byImporter: [{ name: 'Ahold', approvedCount: 2, rejectedCount: 1, approvedBags: 666, rejectedBags: 333, approvedMt: 40.0, rejectedMt: 20.0, rejectionRate: 33 }],
  bySeller: [
    { name: 'Cooxupe', approvedCount: 1, rejectedCount: 1, approvedBags: 333, rejectedBags: 333, approvedMt: 20.0, rejectedMt: 20.0, rejectionRate: 50 },
    { name: 'Ofi', approvedCount: 1, rejectedCount: 0, approvedBags: 333, rejectedBags: 0, approvedMt: 20.0, rejectedMt: 0, rejectionRate: 0 },
  ],
  byRoaster: [],
  byExporter: [
    { name: 'Cooxupe', approvedCount: 1, rejectedCount: 1, approvedBags: 333, rejectedBags: 333, approvedMt: 20.0, rejectedMt: 20.0, rejectionRate: 50 },
    { name: 'Ofi', approvedCount: 1, rejectedCount: 0, approvedBags: 333, rejectedBags: 0, approvedMt: 20.0, rejectedMt: 0, rejectionRate: 0 },
  ],
  rejectionReasons: [{ category: 'Cup (fault)', count: 1 }],
  rejectedMultiReason: 0,
  approvedByRegion: [{ region: 'Cerrado', count: 2, containers: 2, bags: 666, mt: 40.0, pct: 100 }],
  rejectedByRegion: [{ region: 'Cerrado', count: 1, containers: 1, bags: 333, mt: 20.0, pct: 100 }],
  rows: [
    {
      approval_date: '2026-06-02T00:00:00Z', certificate_number: 'SAX-011690/26',
      exporter_name: 'Cooxupe', seller_name: 'Cooxupe', importer_name: 'Ahold', client_name: 'Ahold',
      importer_contract_nr: 'IR0007351-1', roaster_name: 'Unsold', container_nr: 'MSBU 286.641-9',
      ico_marks: '002/1848/1751', bags: 333, mt: 20.0, is_rejected: false, region: 'Cerrado',
    },
    {
      approval_date: '2026-06-03T00:00:00Z', certificate_number: 'SAX-011691/26',
      exporter_name: 'Ofi', seller_name: 'Ofi', importer_name: 'Ahold', client_name: 'Ahold',
      importer_contract_nr: 'IR0007352-1', roaster_name: 'Unsold', container_nr: null,
      ico_marks: null, bags: 333, mt: 20.0, is_rejected: true, region: 'Cerrado',
    },
  ],
  sankey: computeSankeyLayout([{ id: 'a', label: 'A', column: 0 }], [], { width: 720, height: 260 }),
  sankeyColumns: ['Shipper', 'Seller', 'Importer'],
  showSankey: true,
  ...over,
})

const base = (over: Partial<PerformanceReportData> = {}): PerformanceReportData => ({
  client: { id: 'c', name: 'Ahold', logo_url: null, is_roaster: true, sankey_type: 'roaster', role: 'client', is_party: false },
  period: { start_date: '2026-06-01T03:00:00.000Z', end_date: '2026-07-01T03:00:00.000Z', issued_at: '2026-07-06T12:00:00Z' },
  origin: 'Brazil',
  ratings: {
    shippers: [{ rank: 1, name: 'Cooxupe', total: 4, pss: 2, ss: 2, approvalRate: 75 }],
    sellers: [{ rank: 1, name: 'Cooxupe', total: 4, pss: 2, ss: 2, approvalRate: 75 }],
    window: { start: '2026-01-01T03:00:00.000Z', end: '2026-07-01T03:00:00.000Z' },
  },
  pss: bucket(),
  ss: bucket(),
  ...over,
})

describe('PerformanceReport', () => {
  it('renders SS+PSS with Sankey (multi-page)', async () => {
    const buf = await renderToBuffer(React.createElement(PerformanceReport, { data: base() }) as any)
    expect(buf.length).toBeGreaterThan(1000)
  })
  it('renders PSS-only', async () => {
    const buf = await renderToBuffer(
      React.createElement(PerformanceReport, { data: base({ ss: null }) }) as any,
    )
    expect(buf.length).toBeGreaterThan(1000)
  })
  it('renders SS-only with an empty bucket', async () => {
    const empty = bucket({
      totals: {
        evaluated: 0, approved: 0, rejected: 0, rejectionRate: 0,
        bagsApproved: 0, mtApproved: 0, bagsRejected: 0, mtRejected: 0,
        contracts: 0, fcl: 0,
      },
      byImporter: [], bySeller: [], byExporter: [], rejectionReasons: [], approvedByRegion: [], rejectedByRegion: [], rows: [],
      showSankey: false,
    })
    const buf = await renderToBuffer(
      React.createElement(PerformanceReport, { data: base({ pss: null, ss: empty }) }) as any,
    )
    expect(buf.length).toBeGreaterThan(1000)
  })

  it('renders the reject-by-reason overview + top-5 defect columns without error', async () => {
    // Multiple reasons and >5 defects each → exercises the overview bars and
    // the top-5 slice in ReasonsSection.
    const many = bucket({
      rejectionReasons: [
        { category: 'Total defects', count: 6 },
        { category: 'Cupping faults', count: 2 },
        { category: 'Moisture', count: 1 },
      ],
      greenDefects: Array.from({ length: 7 }, (_, i) => ({ name: `Green ${i}`, count: 20 - i, max: 20 - i })),
      cuppingDefects: Array.from({ length: 6 }, (_, i) => ({ name: `Cup ${i}`, kind: 'fault' as const, count: 6 - i })),
      showSankey: false,
    })
    const buf = await renderToBuffer(
      React.createElement(PerformanceReport, { data: base({ ss: null, pss: many }) }) as any,
    )
    expect(buf.length).toBeGreaterThan(1000)
  })

  it('renders single-company Seller and Importer charts + named rejection breakdown', async () => {
    // One seller and one importer still get their bar charts; named defect
    // breakdown present.
    const single = bucket({
      byImporter: [{ name: 'Ahold', approvedCount: 1, rejectedCount: 1, approvedBags: 333, rejectedBags: 333, approvedMt: 20.0, rejectedMt: 20.0, rejectionRate: 50 }],
      bySeller: [{ name: 'Cooxupe', approvedCount: 1, rejectedCount: 1, approvedBags: 333, rejectedBags: 333, approvedMt: 20.0, rejectedMt: 20.0, rejectionRate: 50 }],
      byExporter: [{ name: 'Cooxupe', approvedCount: 1, rejectedCount: 1, approvedBags: 333, rejectedBags: 333, approvedMt: 20.0, rejectedMt: 20.0, rejectionRate: 50 }],
      greenDefects: [{ name: 'Black beans', count: 8, max: 6 }, { name: 'Sour beans', count: 5, max: 3 }],
      cuppingDefects: [{ name: 'Phenol', kind: 'fault', count: 2 }],
      showSankey: false,
    })
    const buf = await renderToBuffer(
      React.createElement(PerformanceReport, { data: base({ pss: null, ss: single }) }) as any,
    )
    expect(buf.length).toBeGreaterThan(1000)
  })

  it('renders a PSS-only report that still carries its own Sankey', async () => {
    const buf = await renderToBuffer(
      React.createElement(PerformanceReport, { data: base({ ss: null, pss: bucket({ showSankey: true }) }) }) as any,
    )
    expect(buf.length).toBeGreaterThan(1000)
  })
})

describe('PerformanceReport content', () => {
  // PerformanceReport has no hooks/context, so it is safe to call directly
  // and walk the returned element tree — proving actual text content, not
  // just that a PDF of some length came out the other end.

  it('KPI band counts contracts (not raw cert count), gates FCL to SS, and gives PSS its own Bags/MT (previously SS-only)', () => {
    const pssBucket = bucket({
      totals: {
        evaluated: 3, approved: 2, rejected: 1, rejectionRate: 33,
        bagsApproved: 111, mtApproved: 1.5, bagsRejected: 50, mtRejected: 0.5,
        contracts: 5, fcl: 0,
      },
      showSankey: false,
    })
    const ssBucket = bucket({
      totals: {
        evaluated: 4, approved: 3, rejected: 1, rejectionRate: 25,
        bagsApproved: 222, mtApproved: 2.5, bagsRejected: 80, mtRejected: 1.0,
        contracts: 9, fcl: 3,
      },
      showSankey: false,
    })
    const el = PerformanceReport({ data: base({ pss: pssBucket, ss: ssBucket }) })
    const texts = collectTexts(el)

    const contractsIdxs = texts.reduce<number[]>((acc, t, i) => (t === 'Contracts' ? [...acc, i] : acc), [])
    expect(contractsIdxs).toHaveLength(2) // one KPI band per bucket, no more
    expect(texts[contractsIdxs[0] - 1]).toBe('5') // PSS band prints first
    expect(texts[contractsIdxs[1] - 1]).toBe('9') // SS band prints second

    const fclIdxs = texts.reduce<number[]>((acc, t, i) => (t === 'FCL' ? [...acc, i] : acc), [])
    expect(fclIdxs).toHaveLength(1) // FCL only ever appears for SS
    expect(texts[fclIdxs[0] - 1]).toBe('3')

    // PSS's own KPI-band Bags/MT values, proving PSS is no longer skipped.
    expect(texts).toContain('111')
    expect(texts).toContain('1.5')
    expect(texts).toContain('222')
    expect(texts).toContain('2.5')
  })

  it('charts Seller and Importer side by side, never the shipper', () => {
    // A roaster client buys through several importers: both axes are
    // multi-company, so both get bars. The shipper axis (byExporter) is
    // multi-company too, but it no longer has a chart of its own.
    const multiImporter = bucket({
      byImporter: [
        { name: 'Ahold', approvedCount: 1, rejectedCount: 1, approvedBags: 333, rejectedBags: 333, approvedMt: 20.0, rejectedMt: 20.0, rejectionRate: 50 },
        { name: 'Olam Europe', approvedCount: 1, rejectedCount: 0, approvedBags: 333, rejectedBags: 0, approvedMt: 20.0, rejectedMt: 0, rejectionRate: 0 },
      ],
      showSankey: false,
    })
    const el = PerformanceReport({ data: base({ pss: multiImporter, ss: multiImporter }) })
    const texts = collectTexts(el)
    expect(texts).toContain('Seller PSS')
    expect(texts).toContain('Importer PSS')
    expect(texts).toContain('Seller SS')
    expect(texts).toContain('Importer SS')
    expect(texts).not.toContain('Exporter PSS')
    expect(texts).not.toContain('Exporter SS')
    expect(texts).not.toContain('REJ. RATE')
  })

  it('QC-client appendix shows the Seller column once a row is not the client\'s own', () => {
    const plain = collectTexts(PerformanceReport({ data: base({ pss: bucket({ showSankey: false }), ss: null }) }))
    expect(plain).not.toContain('Seller')
    const b = bucket({ showSankey: false })
    const mixed = bucket({
      showSankey: false,
      rows: [...b.rows, { ...b.rows[0], certificate_number: 'SAX-011699/26', as_client: false, seller_name: null, exporter_name: 'OFI' }],
    })
    const texts = collectTexts(PerformanceReport({ data: base({ pss: mixed, ss: null }) }))
    expect(texts).toContain('Seller')
    expect(texts).toContain('OFI')
  })

  it('charts a single importer and a single seller too, with no donut', () => {
    // Default fixture has one importer; a single-seller bucket on top of it
    // used to collapse the whole row to a summary card.
    const single = bucket({
      bySeller: [{ name: 'Cooxupe', approvedCount: 2, rejectedCount: 1, approvedBags: 666, rejectedBags: 333, approvedMt: 40.0, rejectedMt: 20.0, rejectionRate: 33 }],
      showSankey: false,
    })
    const el = PerformanceReport({ data: base({ pss: single, ss: single }) })
    const texts = collectTexts(el)
    for (const t of ['Seller PSS', 'Importer PSS', 'Seller SS', 'Importer SS']) expect(texts).toContain(t)
    expect(texts).not.toContain('REJ. RATE')
    expect(texts).not.toContain('Pre-Shipment Sample')
  })

  it('adds an MT column to the region tables and totals it to one decimal', () => {
    const ssBucket = bucket({
      totals: {
        evaluated: 2, approved: 2, rejected: 0, rejectionRate: 0,
        bagsApproved: 900, mtApproved: 88.8, bagsRejected: 0, mtRejected: 0,
        contracts: 1, fcl: 1,
      },
      approvedByRegion: [
        { region: 'Sul de Minas', count: 1, containers: 1, bags: 400, mt: 12.34, pct: 50 },
        { region: 'Cerrado', count: 1, containers: 1, bags: 500, mt: 15.66, pct: 50 },
      ],
      rejectedByRegion: [],
      showSankey: false,
    })
    const el = PerformanceReport({ data: base({ pss: null, ss: ssBucket }) })
    const texts = collectTexts(el)
    expect(texts).toContain('12.3') // row MT, toFixed(1) of 12.34
    expect(texts).toContain('15.7') // row MT, toFixed(1) of 15.66
    expect(texts).toContain('28.0') // total: round((12.34+15.66)*10)/10, then toFixed(1)
  })

  it('shows the appendix Seller column once a row differs from its shipper, with separate approved/rejected totals', () => {
    const row = (over: Partial<PerformanceBucket['rows'][number]>) => ({
      approval_date: '2026-06-02T00:00:00Z', certificate_number: 'SAX-1',
      exporter_name: 'Grano', seller_name: 'Volcafe', importer_name: 'Ahold', client_name: 'Ahold',
      importer_contract_nr: 'IR1', roaster_name: 'Unsold', container_nr: 'C1',
      ico_marks: null, bags: 400, mt: 24.0, is_rejected: false, region: 'Cerrado',
      ...over,
    })
    const ssBucket = bucket({
      totals: {
        evaluated: 2, approved: 1, rejected: 1, rejectionRate: 50,
        bagsApproved: 400, mtApproved: 24.0, bagsRejected: 300, mtRejected: 18.0,
        contracts: 2, fcl: 2,
      },
      rows: [
        row({ certificate_number: 'SAX-1', is_rejected: false }),
        row({ certificate_number: 'SAX-2', is_rejected: true, bags: 300, mt: 18.0 }),
      ],
      showSankey: false,
    })
    const el = PerformanceReport({ data: base({ pss: null, ss: ssBucket }) })
    const texts = collectTexts(el)
    expect(texts).toContain('Seller') // column header — every row's seller (Volcafe) differs from its shipper (Grano)
    expect(texts).toContain('Volcafe')
    expect(texts).toContain('Approved')
    expect(texts).toContain('Rejected')
  })

  it('does not render the appendix Seller column when no row differs from its shipper', () => {
    // Default fixture: seller_name equals exporter_name on every row.
    const el = PerformanceReport({ data: base({ ss: null }) })
    const texts = collectTexts(el)
    expect(texts).not.toContain('Seller')
  })

  it('labels the year-to-date supplier rating with the ratings window, not the report period', () => {
    const data = base()
    const el = PerformanceReport({ data })
    const texts = collectTexts(el)

    // São Paulo days: the year starts "Jan 01", not the "Dec 31" a UTC
    // midnight printed on a São Paulo clock.
    expect(texts).toContain('Jan 01 – Jun 30')
    // base() gives the ratings window and the report period different starts
    // (Jan 1 vs Jun 1), so a regression wiring the period into windowLabel
    // prints "Jun 01 – Jun 30" and fails the line above.
  })

  it('renders the supplier rating table heading once per bucket page', () => {
    const el = PerformanceReport({ data: base() })
    const texts = collectTexts(el)
    expect(texts.filter(t => t === 'Supplier rating · year to date')).toHaveLength(2)
  })

  it('reads the Sankey from each bucket independently, not gated on SS or a report-level flag', () => {
    const pssOn = bucket({ showSankey: true })
    const ssOff = bucket({ showSankey: false })
    const el = PerformanceReport({ data: base({ pss: pssOn, ss: ssOff }) })
    const texts = collectTexts(el)
    expect(texts.filter(t => t === 'Supply chain flow')).toHaveLength(1) // PSS only
  })

  it('renders no supply chain flow when the bucket itself has showSankey=false', () => {
    const noFlow = bucket({ showSankey: false })
    const el = PerformanceReport({ data: base({ pss: null, ss: noFlow }) })
    const texts = collectTexts(el)
    expect(texts).not.toContain('Supply chain flow')
  })
  describe('party report (importer subject)', () => {
    const roasterGroup = (name: string) => ({ name, approvedCount: 1, rejectedCount: 0, approvedBags: 333, rejectedBags: 0, approvedMt: 20.0, rejectedMt: 0, rejectionRate: 0 })
    // Shipper Veloso, seller Volcafe, masked the way the fetcher masks party rows.
    const partyRow = (n: number, client: string | null, roaster: string) => maskShipper({
      approval_date: '2026-06-02T00:00:00Z', certificate_number: `SAX-01169${n}/26`,
      exporter_name: 'Veloso', seller_name: 'Volcafe', importer_name: 'Pazar', client_name: client,
      importer_contract_nr: `IR000735${n}-1`, roaster_name: roaster, container_nr: null,
      ico_marks: null, bags: 333, mt: 20.0, is_rejected: false, region: 'Cerrado',
    })
    const partyBucket = (clients: [string | null, string | null] = ['Ahold', 'Dunkin']) => bucket({
      byRoaster: [roasterGroup('Mother Parkers'), roasterGroup('Reily Foods')],
      bySeller: [roasterGroup('Volcafe')],
      byExporter: [roasterGroup('Volcafe')],
      rows: [partyRow(1, clients[0], 'Mother Parkers'), partyRow(2, clients[1], 'Reily Foods')],
    })
    const partyData = (b = partyBucket(), role: 'importer' | 'roaster' = 'importer') => base({
      client: { id: 'p', name: 'Pazar', logo_url: null, is_roaster: false, sankey_type: role === 'importer' ? 'party_importer' : 'party_roaster', role, is_party: true },
      ratings: {
        shippers: [],
        sellers: [{ rank: 1, name: 'Volcafe', total: 4, pss: 2, ss: 2, approvalRate: 75 }],
        window: { start: '2026-01-01T03:00:00.000Z', end: '2026-07-01T03:00:00.000Z' },
      },
      pss: null,
      ss: b,
    })

    it('draws the roaster chart, a Client column and the seller; no shipper anywhere', () => {
      const texts = collectTexts(PerformanceReport({ data: partyData() }))
      expect(texts).toContain('Roaster SS')
      expect(texts).not.toContain('Importer SS')
      expect(texts).toContain('Client')
      expect(texts).toContain('Mother Parkers')
      expect(texts).toContain('Volcafe')
      expect(texts).not.toContain('By shipper')
      // The shipper-never-appears guarantee is in performance-data.test.ts;
      // the appendix-level defence is in cert-appendix-table.test.ts.
    })

    it('has no Client column when every row names one client, or none', () => {
      for (const clients of [['Ahold', 'Ahold'], [null, null]] as Array<[string | null, string | null]>) {
        const texts = collectTexts(PerformanceReport({ data: partyData(partyBucket(clients)) }))
        expect(texts).not.toContain('Client')
      }
    })

    it('hides the Importer column on an importer report, and keeps it on a roaster report', () => {
      // Two importers, so only the role rule can hide the column.
      const two = partyBucket()
      two.byImporter = [roasterGroup('Pazar'), roasterGroup('Other')]
      const asImporter = collectTexts(PerformanceReport({ data: partyData(two) }))
      expect(asImporter).not.toContain('Importer')
      const asRoaster = collectTexts(PerformanceReport({ data: partyData(two, 'roaster') }))
      expect(asRoaster).toContain('Importer')
    })

    it('leaves a QC-client report as it was: Importer chart and both rating tables', () => {
      const texts = collectTexts(PerformanceReport({ data: base() }))
      expect(texts).toContain('Importer SS')
      expect(texts).not.toContain('Roaster SS')
      expect(texts).toContain('By shipper')
      expect(texts).not.toContain('Client')
    })
  })
})
