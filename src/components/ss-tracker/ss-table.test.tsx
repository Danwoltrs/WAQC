import React, { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SsTable, type SsTableProps } from './ss-table'
import { toggleAll } from '@/lib/ss-tracker/view'
import { ssRow } from '@/lib/ss-tracker/__fixtures__/ss-row'
import type { SsRow } from '@/lib/ss-tracker/types'

const TODAY = '2026-12-21'

function renderTable(props: Partial<SsTableProps> = {}) {
  const all: SsTableProps = {
    rows: [], today: TODAY, selected: new Set(), activeRowKey: null, sort: null,
    onToggle: vi.fn(), onToggleAll: vi.fn(), onOpen: vi.fn(), onHover: vi.fn(), onSort: vi.fn(),
    ...props,
  }
  render(<SsTable {...all} />)
  return all
}

const bodyRows = () => screen.getAllByRole('row').slice(1)

describe('SsTable', () => {
  it('renders one line per row with the contract leg suffix', () => {
    renderTable({ rows: [
      ssRow({ rowKey: 'a', contractLabel: '42977/26', legIndex: 2, legCount: 3 }),
      ssRow({ rowKey: 'b', contractLabel: '43163/26', legIndex: 1, legCount: 1 }),
    ] })
    const [a, b] = bodyRows()
    expect(bodyRows()).toHaveLength(2)
    expect(a).toHaveTextContent('42977/26 · 2/3')
    expect(within(b).getByText('43163/26').closest('td')).toHaveTextContent(/^43163\/26$/)
  })

  it('shows no sys for a row without sys logistics', () => {
    renderTable({ rows: [
      ssRow({ rowKey: 'a', linkedToSys: false, vessel: null, etd: null }),
      ssRow({ rowKey: 'b', linkedToSys: true, vessel: null }),
    ] })
    const [a, b] = bodyRows()
    expect(within(a).getByText('no sys')).toBeInTheDocument()
    expect(within(b).getByText('not set')).toBeInTheDocument()
    expect(within(b).queryByText('no sys')).toBeNull()
  })

  it('calls onOpen with the row key on click and on Enter', async () => {
    const user = userEvent.setup()
    const props = renderTable({ rows: [ssRow({ rowKey: 'a' }), ssRow({ rowKey: 'b', contractLabel: '43164/26' })] })
    const [, b] = bodyRows()
    await user.click(within(b).getByText('43164/26'))
    expect(props.onOpen).toHaveBeenLastCalledWith('b')
    b.focus()
    await user.keyboard('{Enter}')
    expect(props.onOpen).toHaveBeenCalledTimes(2)
    expect(props.onOpen).toHaveBeenLastCalledWith('b')
  })

  it('ticking a row selects it without opening it', async () => {
    const user = userEvent.setup()
    const props = renderTable({ rows: [ssRow({ rowKey: 'a', contractLabel: '42977/26' })] })
    await user.click(screen.getByRole('checkbox', { name: 'Select 42977/26' }))
    expect(props.onToggle).toHaveBeenCalledWith('a', true)
    expect(props.onOpen).not.toHaveBeenCalled()
  })

  it('selecting the header checkbox selects every visible row', async () => {
    const user = userEvent.setup()
    const rows = [ssRow({ rowKey: 'a', contractLabel: 'A-1' }), ssRow({ rowKey: 'b', contractLabel: 'B-1' }), ssRow({ rowKey: 'c', contractLabel: 'C-1' })]
    function Harness({ visible }: { visible: SsRow[] }) {
      const [selected, setSelected] = useState<Set<string>>(new Set())
      return (
        <SsTable
          rows={visible} today={TODAY} selected={selected} activeRowKey={null} sort={null}
          onToggle={() => {}} onToggleAll={(checked) => setSelected(s => toggleAll(s, visible, checked))}
          onOpen={() => {}} onHover={() => {}} onSort={() => {}}
        />
      )
    }
    render(<Harness visible={rows} />)
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }))
    for (const label of ['A-1', 'B-1', 'C-1']) {
      expect(screen.getByRole('checkbox', { name: `Select ${label}` })).toBeChecked()
    }
    expect(screen.getByRole('checkbox', { name: 'Select all' })).toBeChecked()
  })

  it('disables every checkbox in a read-only lab view', () => {
    renderTable({ readOnly: true, rows: [ssRow({ rowKey: 'a', contractLabel: 'A-1' })] })
    expect(screen.getByRole('checkbox', { name: 'Select all' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Select A-1' })).toBeDisabled()
  })

  it('sorts on a header click and marks the sorted column', async () => {
    const user = userEvent.setup()
    const props = renderTable({ rows: [ssRow()], sort: { key: 'etd', dir: 'desc' } })
    await user.click(screen.getByRole('button', { name: /^Bags/ }))
    expect(props.onSort).toHaveBeenCalledWith('bags')
    expect(screen.getByRole('columnheader', { name: /ETD/ })).toHaveAttribute('aria-sort', 'descending')
  })

  it('shows the cells the derive layer reads: PSS cert, SS with rejections, the check chip and an urgent ask', () => {
    renderTable({ rows: [ssRow({
      rowKey: 'a',
      pss: [
        { certificateNumber: 'R-SAG-011986/26', rejected: true, cuppedOn: null, decidedOn: null, reason: 'Defects 18' },
        { certificateNumber: 'SAG-012015/26', rejected: false, cuppedOn: null, decidedOn: null, reason: null },
      ],
      approvedOnNth: 2, ssReceived: 1, ssRejected: 1, containersExpected: 3,
      stuffing: { date: '2026-12-22', time: null, place: null, source: 'typed', confirmedByName: null, confirmedAt: '2026-12-19T12:00:00Z' },
      requests: [{ kind: 'stuffing', nth: 3, sentAt: '2026-12-18T13:02:00Z', sentByName: 'Anderson', to: [], viaPssEmail: false }],
    })] })
    const [row] = bodyRows()
    expect(within(row).getByText('SAG-012015/26')).toBeInTheDocument()
    expect(within(row).queryByText('R-SAG-011986/26')).toBeNull()
    expect(within(row).getByText('1/3').className).toContain('text-red')
    expect(within(row).getByText('22/12 · collect or send?').className).toContain('bg-amber')
    expect(within(row).getByText('3rd URGENT · 18/12').className).toContain('bg-red')
  })

  it('shows skeleton rows while loading and one muted line for an empty tab', () => {
    const { unmount, container } = render(<SsTable rows={[]} loading today={TODAY} selected={new Set()} activeRowKey={null} sort={null}
      onToggle={() => {}} onToggleAll={() => {}} onOpen={() => {}} onHover={() => {}} onSort={() => {}} />)
    expect(screen.getByRole('table')).toHaveAttribute('aria-busy', 'true')
    expect(container.querySelectorAll('tbody tr')).toHaveLength(8)
    expect(screen.queryByText('Nothing here.')).toBeNull()
    unmount()
    renderTable({ rows: [] })
    expect(screen.getByText('Nothing here.')).toBeInTheDocument()
  })

  it('sizes every column in pixels and never draws the table narrower than all of them together', () => {
    renderTable({ rows: [ssRow()] })
    const headers = screen.getAllByRole('columnheader')
    for (const th of headers) expect(th.style.width).toMatch(/^\d+px$/)
    const total = headers.reduce((sum, th) => sum + Number.parseInt(th.style.width, 10), 0)
    expect(screen.getByRole('table').style.minWidth).toBe(`${total}px`)
  })
})
