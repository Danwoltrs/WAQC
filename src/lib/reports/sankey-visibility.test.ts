import { describe, it, expect } from 'vitest'
import { buildSankey, type WeeklySSCertRow } from '@/lib/report-data'
import { sankeyVisible } from './sankey-visibility'

const row = (over: Partial<WeeklySSCertRow>): WeeklySSCertRow => ({
  approval_date: '2026-01-05', certificate_number: 'X-1/26', exporter_name: 'Shipper A', seller_name: 'Seller A',
  importer_name: 'Importer A', client_name: 'Client', importer_contract_nr: null, roaster_name: 'Roaster A',
  container_nr: null, ico_marks: null, bags: 300, mt: 18, is_rejected: false, ...over,
})
const visible = (type: Parameters<typeof buildSankey>[2], rows: WeeklySSCertRow[]) => {
  const { layout, columns } = buildSankey(rows, [], type)
  return sankeyVisible(type, columns, layout)
}

describe('sankeyVisible', () => {
  it('hides a party chain of one seller and one importer', () => {
    expect(visible('party_roaster', [row({})])).toBe(false)
  })
  it('shows a party chain with two sellers', () => {
    expect(visible('party_roaster', [row({}), row({ exporter_name: 'Seller B' })])).toBe(true)
  })
  it('keeps the two-column gate for a client of type importer, even when it branches', () => {
    expect(visible('importer', [row({}), row({ seller_name: 'Seller B' })])).toBe(false)
  })
  it('hides a final_buyer chain of single nodes', () => {
    expect(visible('final_buyer', [row({})])).toBe(false)
  })
  it('shows a branching final_buyer chain', () => {
    expect(visible('final_buyer', [row({}), row({ roaster_name: 'Roaster B' })])).toBe(true)
  })
  it('hides a chain without links', () => {
    expect(visible('party_roaster', [row({ bags: 0 })])).toBe(false)
  })
})
