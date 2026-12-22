import { describe, expect, it } from 'vitest'
import { clientOptions, filterRows, nextSort, rowsInTab, sortRows, tabCounts, toggleAll } from './view'
import { ssRow } from './__fixtures__/ss-row'
import type { StuffingFact } from './types'

const stuffing = (date: string): StuffingFact => ({ date, time: null, place: null, source: 'typed', confirmedByName: null, confirmedAt: '2026-12-19T12:00:00Z' })
const keys = (rows: { rowKey: string }[]) => rows.map(r => r.rowKey)

describe('tracker view', () => {
  it('counts each tab, All being every row not on Done', () => {
    const rows = [
      ssRow({ rowKey: 'a', tab: 'ask' }), ssRow({ rowKey: 'b', tab: 'ask' }), ssRow({ rowKey: 'c', tab: 'waiting' }),
      ssRow({ rowKey: 'd', tab: 'pickups' }), ssRow({ rowKey: 'e', tab: 'done' }),
    ]
    expect(tabCounts(rows)).toEqual({ ask: 2, waiting: 1, check: 0, pickups: 1, send: 0, all: 4, done: 1 })
    expect(keys(rowsInTab(rows, 'all'))).toEqual(['a', 'b', 'c', 'd'])
    expect(keys(rowsInTab(rows, 'done'))).toEqual(['e'])
  })

  it('lists Pickups by stuffing date, earliest first, rows without a date last', () => {
    const rows = [
      ssRow({ rowKey: 'none', tab: 'pickups' }),
      ssRow({ rowKey: 'late', tab: 'pickups', stuffing: stuffing('2026-12-29') }),
      ssRow({ rowKey: 'early', tab: 'pickups', stuffing: stuffing('2026-12-22') }),
    ]
    expect(keys(rowsInTab(rows, 'pickups'))).toEqual(['early', 'late', 'none'])
  })

  it('searches contract, refs, shipper, client, every PSS certificate and the leg containers, case-insensitive', () => {
    const row = ssRow({
      rowKey: 'a', contractLabel: '42977/26', clientRef: 'IR0008750-1', sellerRef: 'MIT-9', shipperName: 'Mitsui', clientName: 'Ahold',
      containerNumbers: ['MSKU1234567'],
      pss: [
        { certificateNumber: 'R-SAK-011958/26', rejected: true, cuppedOn: null, decidedOn: null, reason: null },
        { certificateNumber: 'SAK-012016/26', rejected: false, cuppedOn: null, decidedOn: null, reason: null },
      ],
    })
    const other = ssRow({ rowKey: 'b', contractLabel: '1', clientRef: null, sellerRef: null, shipperName: 'Eisa', clientName: 'Blaser', pss: [] })
    for (const q of ['42977', 'ir0008750', 'mit-9', 'MITSUI', 'ahold', 'r-sak-011958', 'msku1234567']) {
      expect(keys(filterRows([row, other], { client: 'all', search: q }))).toEqual(['a'])
    }
    expect(keys(filterRows([row, other], { client: 'all', search: '  ' }))).toEqual(['a', 'b'])
  })

  it('filters by client and offers the clients present in the rows', () => {
    const rows = [
      ssRow({ rowKey: 'a', clientId: 'cl2', clientName: 'Blaser' }),
      ssRow({ rowKey: 'b', clientId: 'cl1', clientName: 'Ahold' }),
      ssRow({ rowKey: 'c', clientId: 'cl1', clientName: 'Ahold' }),
    ]
    expect(clientOptions(rows)).toEqual([{ value: 'cl1', label: 'Ahold' }, { value: 'cl2', label: 'Blaser' }])
    expect(keys(filterRows(rows, { client: 'cl1', search: '' }))).toEqual(['b', 'c'])
  })

  it('sorts on a column ascending, then descending, then back to the given order, empty values last', () => {
    const rows = [ssRow({ rowKey: 'a', bags: 640 }), ssRow({ rowKey: 'b', bags: null }), ssRow({ rowKey: 'c', bags: 1080 })]
    const asc = nextSort(null, 'bags')
    expect(keys(sortRows(rows, asc))).toEqual(['a', 'c', 'b'])
    const desc = nextSort(asc, 'bags')
    expect(keys(sortRows(rows, desc))).toEqual(['c', 'a', 'b'])
    expect(nextSort(desc, 'bags')).toBeNull()
    expect(nextSort(desc, 'etd')).toEqual({ key: 'etd', dir: 'asc' })
    expect(keys(sortRows(rows, null))).toEqual(['a', 'b', 'c'])
  })

  it('sorts contract numbers as numbers', () => {
    const rows = [ssRow({ rowKey: 'big', contractLabel: '4500012345' }), ssRow({ rowKey: 'small', contractLabel: '42977/26' })]
    expect(keys(sortRows(rows, { key: 'contract', dir: 'asc' }))).toEqual(['small', 'big'])
  })

  it('the header box adds or removes the visible rows only', () => {
    const visible = [ssRow({ rowKey: 'a' }), ssRow({ rowKey: 'b' })]
    expect([...toggleAll(new Set(['x']), visible, true)].sort()).toEqual(['a', 'b', 'x'])
    expect([...toggleAll(new Set(['a', 'b', 'x']), visible, false)]).toEqual(['x'])
  })
})
