import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SsTable } from '@/components/ss-tracker/ss-table'
import { rowsToCsv } from './csv'
import { ssRow } from './__fixtures__/ss-row'

const TODAY = '2026-12-21'
const lines = (csv: string) => csv.split('\r\n')
const noop = () => {}

describe('rowsToCsv', () => {
  it('writes one header line and one line per row, quoting commas and quotes', () => {
    const csv = rowsToCsv([
      ssRow({ rowKey: 'a', quality: 'NY 2/3, "fine cup"' }),
      ssRow({ rowKey: 'b', contractLabel: '43164/26' }),
    ], TODAY)
    const out = lines(csv)
    expect(out).toHaveLength(3)
    expect(out[0].startsWith('Ship,Contract,')).toBe(true)
    expect(out[1]).toContain(',"NY 2/3, ""fine cup""",')
    expect(out[2].split(',')[1]).toBe('43164/26')
  })

  it('has the same columns as the table, without the checkbox', () => {
    render(createElement(SsTable, {
      rows: [], today: TODAY, selected: new Set<string>(), activeRowKey: null, sort: null,
      onToggle: noop, onToggleAll: noop, onOpen: noop, onHover: noop, onSort: noop,
    }))
    const tableColumns = screen.getAllByRole('columnheader').map(th => th.textContent ?? '')
    expect(tableColumns[0]).toBe('')                       // the select-all box
    const header = lines(rowsToCsv([], TODAY))[0]
    expect(header).toBe(tableColumns.slice(1).join(','))
    expect(header).toBe('Ship,Contract,Client,Client ref,Quality,Shipper,Bags,Cont.,Vessel,ETD,PSS cert,SS,Stuffing,Asked')
  })

  it('writes the cells as the table shows them, dates as ISO and the SS count in words so a spreadsheet keeps them', () => {
    const [, line] = lines(rowsToCsv([ssRow({
      contractLabel: '42977/26', legIndex: 2, legCount: 3, ssReceived: 1, containersExpected: 3,
      stuffing: { date: '2026-12-22', time: '14:00', place: null, source: 'typed', confirmedByName: null, confirmedAt: '2026-12-19T12:00:00Z' },
      nextStep: 'collect',
    })], TODAY))
    expect(line).toBe(
      '2026-12,42977/26 · 2/3,Ahold,IR0008993-1,SAG · NY 2/3 SC 17/18,Eisa,1020,3,Cap San Marco,2027-01-03,SAG-012015/26,1 of 3,22/12 · collect,Not asked',
    )
  })

  it('leaves placeholders empty and says no sys for a row without sys logistics', () => {
    const [, line] = lines(rowsToCsv([ssRow({
      linkedToSys: false, vessel: null, etd: null, clientRef: null, pss: [], shipMonth: 'Jan/27',
    })], TODAY))
    const cells = line.split(',')
    expect(cells[0]).toBe('Jan/27')
    expect(cells[3]).toBe('')
    expect(cells[8]).toBe('no sys')
    expect(cells[9]).toBe('')
    expect(cells[10]).toBe('')
    expect(cells[12]).toBe('')
  })

  it('keeps a cell that starts like a formula as text', () => {
    const [, line] = lines(rowsToCsv([ssRow({ shipperName: '=HYPERLINK("x")' })], TODAY))
    expect(line).toContain(`,"'=HYPERLINK(""x"")",`)
  })
})
