import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import * as fontkit from 'fontkit'
import React from 'react'
import { renderToBuffer, Document, Page } from '@react-pdf/renderer'
import '@/components/pdf/certificate/certificate-styles'
import { CertAppendixTable, cellText, visibleCols, totalsCols, shouldShowSeller, totalsRowsToRender } from './cert-appendix-table'
import type { WeeklySSCertRow } from '@/lib/report-data'

function collectTexts(node: unknown): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(collectTexts)
  if (typeof node === 'object' && 'type' in (node as Record<string, unknown>)) {
    const { type, props } = node as { type: unknown; props?: { children?: unknown } }
    if (typeof type === 'function') return collectTexts((type as (p: unknown) => unknown)(props))
    return collectTexts(props?.children)
  }
  return []
}

const row = (over: Partial<WeeklySSCertRow> = {}): WeeklySSCertRow => ({
  approval_date: '2026-02-26T00:00:00Z', certificate_number: '36.686/26',
  exporter_name: 'Cooxupe', seller_name: 'Cooxupe', importer_name: 'Coffee America', client_name: 'Ahold',
  importer_contract_nr: 'P07113.000', roaster_name: 'Unsold', container_nr: 'TCKU 186.924-2',
  ico_marks: '002/4600/1551', bags: 333, mt: 20.0, is_rejected: false,
  ...over,
})

describe('cellText — shipper', () => {
  it('shows the shipper on the subject’s own certificates and a dash where it is not the client', () => {
    expect(cellText(row({ exporter_name: 'Veloso' }), 'shipper')).toBe('Veloso')
    expect(cellText(row({ exporter_name: 'Veloso', as_client: true }), 'shipper')).toBe('Veloso')
    expect(cellText(row({ exporter_name: 'Volcafe', as_client: false }), 'shipper')).toBe('—')
  })
})

describe('cellText — seller on party rows', () => {
  it('falls back to the masked exporter when seller_name is blank', () => {
    expect(cellText(row({ seller_name: '', exporter_name: 'OFI', as_client: false }), 'seller')).toBe('OFI')
    expect(cellText(row({ seller_name: null, exporter_name: 'OFI', as_client: true }), 'seller')).toBe('—')
    expect(cellText(row({ seller_name: 'Volcafe', exporter_name: 'OFI', as_client: false }), 'seller')).toBe('Volcafe')
  })
})

describe('visibleCols', () => {
  const sums100 = (cols: Array<{ width: string }>) => {
    const sum = cols.reduce((s, c) => s + parseFloat(c.width), 0)
    expect(sum).toBeGreaterThan(99.9)
    expect(sum).toBeLessThan(100.1)
  }
  it('full SS layout has 12 columns summing to ~100%', () => {
    const cols = visibleCols()
    expect(cols.map(c => c.key)).toEqual([
      'date', 'contract', 'cert', 'shipper', 'seller', 'importer', 'roaster',
      'container', 'ico', 'bags', 'mt', 'status',
    ])
    sums100(cols)
  })
  it('hideShipper drops the shipper column; showClient adds Client with the freed 70 weight', () => {
    const cols = visibleCols({ hideShipper: true, showClient: true })
    expect(cols.find(c => c.key === 'shipper')).toBeUndefined()
    const client = cols.find(c => c.key === 'client')!
    expect(client.label).toBe('Client')
    expect(client.weight).toBe(70)
    sums100(cols)
  })
  it('has no Client column unless asked for', () => {
    expect(visibleCols().find(c => c.key === 'client')).toBeUndefined()
  })
  it('drops roaster, container and seller columns on demand, widths renormalized', () => {
    const cols = visibleCols({ hideRoaster: true, hideContainer: true, hideSeller: true })
    expect(cols.find(c => c.key === 'roaster')).toBeUndefined()
    expect(cols.find(c => c.key === 'container')).toBeUndefined()
    expect(cols.find(c => c.key === 'seller')).toBeUndefined()
    sums100(cols)
  })
  it('PSS drops ICO + Container + Importer (single importer) columns', () => {
    const cols = visibleCols({ hideContainer: true, hideIco: true, hideImporter: true })
    expect(cols.find(c => c.key === 'ico')).toBeUndefined()
    expect(cols.find(c => c.key === 'importer')).toBeUndefined()
    expect(cols.find(c => c.key === 'container')).toBeUndefined()
    expect(cols.find(c => c.key === 'shipper')).toBeDefined()
    sums100(cols)
  })
})

describe('visibleCols — nothing wraps (real Inter metrics)', () => {
  const inter = (w: 400 | 700) => fontkit.openSync(join(process.cwd(), `test/fonts/inter/Inter-${w}.ttf`)) as any
  const regular = inter(400)
  const bold = inter(700)
  const width = (font: any, s: string, size: number) =>
    font.layout(s).glyphs.reduce((a: number, g: any) => a + g.advanceWidth, 0) / font.unitsPerEm * size
  // A4 landscape less 24pt margins; 5pt padding each side + 1pt border.
  const TABLE = 841.89 - 48
  const usable = (pct: string) => (parseFloat(pct) / 100) * TABLE - 11

  // The widest values the 21–25/09/2026 Dunkin report printed, per column.
  const WIDEST: Record<string, string> = {
    date: '21/09/26', contract: 'S049504-10', cert: 'BR-037362/26', shipper: 'Sucden Brasil',
    seller: 'Sucden Brasil', importer: 'Hamburg Coffee', roaster: 'S & D / WESTROCK',
    container: 'MRKU 815.0973-3', ico: '002/1145/5599', bags: '3,334', mt: '200.0', status: 'Approved',
  }

  it.each([
    ['every column (Seller shown)', {}],
    ['the SS layout without Seller', { hideSeller: true }],
  ])('%s: headers, values and bold totals fit on one line', (_name, hidden) => {
    for (const c of visibleCols(hidden)) {
      const room = usable(c.width)
      expect(width(bold, c.label, 8.5), `${c.key} header`).toBeLessThanOrEqual(room)
      expect(width(c.key === 'status' ? bold : regular, WIDEST[c.key], 8), `${c.key} value`).toBeLessThanOrEqual(room)
    }
    const cols = visibleCols(hidden)
    const room = (k: string) => usable(cols.find(c => c.key === k)!.width)
    const label = usable(totalsCols(cols)[0].width)
    expect(width(bold, 'Approved', 9.5)).toBeLessThanOrEqual(label)
    expect(width(bold, '12,666', 9.5)).toBeLessThanOrEqual(room('bags'))
    expect(width(bold, '500.0', 9.5)).toBeLessThanOrEqual(room('mt'))
  })

  it('keeps MT no wider than Bags', () => {
    const cols = visibleCols({ hideSeller: true })
    expect(parseFloat(cols.find(c => c.key === 'mt')!.width))
      .toBeLessThanOrEqual(parseFloat(cols.find(c => c.key === 'bags')!.width))
  })
})

describe('shouldShowSeller', () => {
  it('is true when any row has a seller different from its shipper', () => {
    expect(shouldShowSeller([
      row({ exporter_name: 'Grano Trading', seller_name: 'Volcafe CH' }),
      row({ exporter_name: 'Ecom', seller_name: 'Ecom' }),
    ])).toBe(true)
  })
  it('is false when every seller repeats its shipper', () => {
    expect(shouldShowSeller([
      row({ exporter_name: 'Ecom', seller_name: 'Ecom' }),
      row({ exporter_name: 'Comexim', seller_name: ' comexim ' }),
    ])).toBe(false)
  })
  it('is false when no row records a seller', () => {
    expect(shouldShowSeller([row({ seller_name: null }), row({ seller_name: '  ' })])).toBe(false)
  })
})

describe('totalsRowsToRender', () => {
  const APPROVED = { certificate_count: 1, bag_count: 333, mt: 20.0 }
  const REJECTED = { certificate_count: 2, bag_count: 666, mt: 40.0 }
  const ZERO = { certificate_count: 0, bag_count: 0, mt: 0 }

  it('all-approved period renders only the approved row', () => {
    const rows = totalsRowsToRender({ approved: APPROVED, rejected: ZERO })
    expect(rows.map(r => r.key)).toEqual(['approved'])
  })
  it('all-rejected period renders only the rejected row', () => {
    const rows = totalsRowsToRender({ approved: ZERO, rejected: REJECTED })
    expect(rows.map(r => r.key)).toEqual(['rejected'])
  })
  it('mixed period renders both rows, approved first', () => {
    const rows = totalsRowsToRender({ approved: APPROVED, rejected: REJECTED })
    expect(rows.map(r => r.key)).toEqual(['approved', 'rejected'])
  })
  it('empty period renders neither row', () => {
    const rows = totalsRowsToRender({ approved: ZERO, rejected: ZERO })
    expect(rows).toEqual([])
  })
})

describe('CertAppendixTable', () => {
  it('renders approved + rejected rows to a non-empty PDF', async () => {
    const el = React.createElement(Document, {}, React.createElement(Page, { size: 'A4', orientation: 'landscape' },
      React.createElement(CertAppendixTable, {
        rows: [row(), row({ certificate_number: '36.687/26', is_rejected: true })],
        totals: {
          approved: { certificate_count: 1, bag_count: 333, mt: 20.0 },
          rejected: { certificate_count: 1, bag_count: 333, mt: 20.0 },
        },
        hideRoasterCol: false,
      }),
    ))
    const buf = await renderToBuffer(el as any)
    expect(buf.length).toBeGreaterThan(1000)
  })
  it('renders the PSS variant (no container/ICO/importer columns)', async () => {
    const el = React.createElement(Document, {}, React.createElement(Page, { size: 'A4', orientation: 'landscape' },
      React.createElement(CertAppendixTable, {
        rows: [row({ container_nr: null, ico_marks: null })],
        totals: {
          approved: { certificate_count: 1, bag_count: 333, mt: 20.0 },
          rejected: { certificate_count: 1, bag_count: 333, mt: 20.0 },
        },
        hideRoasterCol: true,
        hideContainerCol: true,
        hideIcoCol: true,
        hideImporterCol: true,
      }),
    ))
    const buf = await renderToBuffer(el as any)
    expect(buf.length).toBeGreaterThan(1000)
  })

  it('renders an all-rejected table without a zeroed approved total', async () => {
    const el = React.createElement(Document, {}, React.createElement(Page, { size: 'A4', orientation: 'landscape' },
      React.createElement(CertAppendixTable, {
        rows: [row({ is_rejected: true }), row({ certificate_number: '36.688/26', is_rejected: true })],
        totals: {
          approved: { certificate_count: 0, bag_count: 0, mt: 0 },
          rejected: { certificate_count: 2, bag_count: 666, mt: 40.0 },
        },
        hideRoasterCol: false,
      }),
    ))
    const buf = await renderToBuffer(el as any)
    expect(buf.length).toBeGreaterThan(1000)
  })
})

describe('CertAppendixTable on a party report', () => {
  it('never prints the shipper, even on an unmasked row', () => {
    const el = CertAppendixTable({
      rows: [row({ exporter_name: 'Veloso', seller_name: 'Volcafe' })],
      totals: { approved: { certificate_count: 1, bag_count: 333, mt: 20 }, rejected: { certificate_count: 0, bag_count: 0, mt: 0 } },
      hideRoasterCol: false,
      hideShipperCol: true,
    })
    const texts = collectTexts(el)
    expect(texts).toContain('Volcafe')
    expect(texts).not.toContain('Shipper')
    expect(texts.some(t => t.includes('Veloso'))).toBe(false)
  })
})
