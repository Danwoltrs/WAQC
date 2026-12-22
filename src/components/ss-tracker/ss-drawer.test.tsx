import React, { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ssRow } from '@/lib/ss-tracker/__fixtures__/ss-row'
import type { SsRow, StuffingFact } from '@/lib/ss-tracker/types'
import { SsDrawer } from './ss-drawer'

const TODAY = '2026-12-21'
const KEY = 'c:k1|leg1'
const CONFIRMED: StuffingFact = {
  date: '2026-12-20', time: '08:00', place: 'Armazém Eisa, Guarujá', source: 'typed',
  confirmedByName: 'Anderson Silva', confirmedAt: '2026-12-19T14:05:00Z',
}

const handlers = () => ({ onClose: vi.fn(), onRowChange: vi.fn(), onReload: vi.fn(), onAsk: vi.fn(), onOpenRow: vi.fn() })
type Handlers = ReturnType<typeof handlers>

/** The page's part: the drawer shows whatever row the page hands it, and the page takes the changed row. */
function Harness({ initial, readOnly = false, h }: { initial: SsRow; readOnly?: boolean; h: Handlers }) {
  const [row, setRow] = useState(initial)
  return (
    <SsDrawer
      row={row}
      labId="lab1"
      today={TODAY}
      readOnly={readOnly}
      onClose={h.onClose}
      onRowChange={(next) => { h.onRowChange(next); setRow(next) }}
      onReload={h.onReload}
      onAsk={h.onAsk}
      onOpenRow={h.onOpenRow}
    />
  )
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

/** The PATCH bodies sent, in order. */
const patches = () => fetchMock.mock.calls
  .filter(([, init]) => init?.method === 'PATCH')
  .map(([url, init]) => ({ url, body: JSON.parse(init.body) }))

describe('SsDrawer', () => {
  it('shows the row: header, logistics, PSS and the requests newest first', () => {
    const h = handlers()
    render(<Harness h={h} initial={ssRow({
      rowKey: KEY, legIndex: 1, legCount: 2, etdActual: true, logisticsAskedOn: '2026-12-19',
      milestone: 'Empty container at shipper', milestoneAt: '2026-12-20T12:00:00Z',
      otherLegs: [{ rowKey: 'c:k1|leg2', legIndex: 2, etd: '2027-01-20', vessel: 'MSC Ines' }],
      requests: [
        { kind: 'stuffing', nth: 2, sentAt: '2026-12-17T12:00:00Z', sentByName: 'Anderson Silva', to: ['qc@eisa.com.br'], viaPssEmail: false },
        { kind: 'stuffing', nth: 1, sentAt: '2026-12-10T12:00:00Z', sentByName: null, to: ['qc@eisa.com.br'], viaPssEmail: true },
      ],
      nextNth: { stuffing: 3, send_ss: 1 },
    })} />)
    const drawer = screen.getByRole('complementary', { name: 'Contract 43163/26' })
    expect(drawer).toHaveTextContent('Ahold · IR0008993-1 · ship Dec 26')
    expect(drawer).toHaveTextContent('Eisa · SAG · NY 2/3 SC 17/18 · 1020 bags · 3 cont.')
    expect(drawer).toHaveTextContent('03/01 actual')
    expect(drawer).toHaveTextContent('Empty container at shipper since 20/12')
    expect(drawer).toHaveTextContent('Logistics asked the shipper 19/12')
    expect(drawer).toHaveTextContent('SAG-012015/26')
    expect(within(screen.getByRole('list', { name: 'Requests' })).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      '2nd stuffing request · 17/12 · Anderson Silva · to qc@eisa.com.br',
      '1st stuffing request · In the PSS approval email · 10/12',
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Leg 2/2 · MSC Ines · ETD 20/01' }))
    expect(h.onOpenRow).toHaveBeenCalledWith('c:k1|leg2')
    expect(drawer).not.toHaveTextContent(/SAN-\d/)
  })

  it('lists the requests and the changes on the row together, newest first', () => {
    render(<Harness h={handlers()} initial={ssRow({
      rowKey: KEY, finished: 'closed', closedReason: 'No SS needed', tab: 'done',
      requests: [{ kind: 'stuffing', nth: 1, sentAt: '2026-12-17T12:00:00Z', sentByName: 'Anderson Silva', to: ['qc@eisa.com.br'], viaPssEmail: false }],
      events: [
        { kind: 'closed', reason: 'No SS needed', at: '2026-12-19T12:00:00Z', byName: 'Anderson Silva' },
        { kind: 'stuffing_set', date: '2026-12-22', time: '14:00', place: null, at: '2026-12-15T12:00:00Z', byName: null },
      ],
    })} />)
    expect(within(screen.getByRole('list', { name: 'Requests' })).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      'Closed: No SS needed · 19/12 · Anderson Silva',
      '1st stuffing request · 17/12 · Anderson Silva · to qc@eisa.com.br',
      'Stuffing date set to 22/12 14:00 · 15/12',
    ])
  })

  it('says where ship month and containers come from on a row with no sys contract', () => {
    render(<Harness h={handlers()} initial={ssRow({ linkedToSys: false, vessel: null, etd: null, booking: null, shipmentId: null })} />)
    expect(screen.getByText('No sys contract. Ship month and containers come from the PSS.')).toBeInTheDocument()
  })

  it('labels the ask button by the next count', async () => {
    const h = handlers()
    const { unmount } = render(<Harness h={h} initial={ssRow({ rowKey: KEY, nextNth: { stuffing: 3, send_ss: 1 } })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask again (3rd, URGENT)' }))
    expect(h.onAsk).toHaveBeenCalledWith('stuffing', [KEY])
    expect(screen.queryByRole('button', { name: /Ask to send the SS/ })).toBeNull()
    unmount()

    render(<Harness h={h} initial={ssRow({ rowKey: KEY, stuffing: CONFIRMED, nextStep: 'send', nextNth: { stuffing: 2, send_ss: 2 } })} />)
    expect(screen.getByRole('button', { name: 'Ask again (2nd)' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ask to send the SS (2nd)' }))
    expect(h.onAsk).toHaveBeenLastCalledWith('send_ss', [KEY])
  })

  it('hides the ask buttons on a finished row', () => {
    render(<Harness h={handlers()} initial={ssRow({ finished: 'closed', closedReason: 'No SS needed', tab: 'done' })} />)
    expect(screen.queryByRole('button', { name: /^Ask/ })).toBeNull()
    expect(screen.getByText('Closed · No SS needed')).toBeInTheDocument()
  })

  it('saving a typed date sends set_stuffing and shows the confirmed date', async () => {
    const h = handlers()
    fetchMock.mockResolvedValueOnce(json({ ok: true, row: ssRow({ rowKey: KEY, stuffing: CONFIRMED, tab: 'check' }) }))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Type stuffing date' }))
    await userEvent.type(screen.getByLabelText('Date'), '20/12')
    expect(screen.getByText('20/12/2026')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Time'), '08:00')
    await userEvent.type(screen.getByLabelText('Place'), 'Armazém Eisa, Guarujá')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByText('Stuffing 20/12 08:00')).toBeInTheDocument())
    expect(patches()).toEqual([{
      url: '/api/ss-tracker/row?lab=lab1',
      body: { action: 'set_stuffing', rowKey: KEY, date: '2026-12-20', time: '08:00', place: 'Armazém Eisa, Guarujá' },
    }])
    expect(h.onRowChange).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/confirmed by Anderson Silva 19\/12/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Date')).toBeNull()
  })

  it('refuses a date that is not one and sends nothing', async () => {
    render(<Harness h={handlers()} initial={ssRow({ rowKey: KEY })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Type stuffing date' }))
    await userEvent.type(screen.getByLabelText('Date'), '31/02')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('Type the date as dd/mm or dd/mm/yyyy.')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('They send records the next step and opens the send_ss request', async () => {
    const h = handlers()
    fetchMock.mockResolvedValueOnce(json({ ok: true, row: ssRow({ rowKey: KEY, stuffing: CONFIRMED, nextStep: 'send', tab: 'send' }) }))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY, stuffing: CONFIRMED, tab: 'check' })} />)
    expect(screen.getByText('Pick one. The row stays under Check reply until you do.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'They send' }))
    await waitFor(() => expect(h.onAsk).toHaveBeenCalledWith('send_ss', [KEY]))
    expect(patches().map(p => p.body)).toEqual([{ action: 'set_next', rowKey: KEY, next: 'send' }])
    expect(screen.getByRole('radio', { name: 'They send' })).toHaveAttribute('data-state', 'on')
  })

  it('We collect records the next step and asks for nothing', async () => {
    const h = handlers()
    fetchMock.mockResolvedValueOnce(json({ ok: true, row: ssRow({ rowKey: KEY, stuffing: CONFIRMED, nextStep: 'collect', tab: 'pickups' }) }))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY, stuffing: CONFIRMED, tab: 'check' })} />)
    await userEvent.click(screen.getByRole('radio', { name: 'We collect' }))
    await waitFor(() => expect(screen.getByRole('radio', { name: 'We collect' })).toHaveAttribute('data-state', 'on'))
    expect(patches().map(p => p.body)).toEqual([{ action: 'set_next', rowKey: KEY, next: 'collect' }])
    expect(h.onAsk).not.toHaveBeenCalled()
  })

  it('a refused change shows why, asks for the rows again and opens nothing', async () => {
    const h = handlers()
    fetchMock.mockResolvedValueOnce(json({ error: 'Could not save the change' }, 500))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY, stuffing: CONFIRMED })} />)
    await userEvent.click(screen.getByRole('radio', { name: 'They send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the change')
    expect(h.onReload).toHaveBeenCalledTimes(1)
    expect(h.onRowChange).not.toHaveBeenCalled()
    expect(h.onAsk).not.toHaveBeenCalled()
  })

  it('a row that no longer shows after the change closes the drawer and reloads', async () => {
    const h = handlers()
    fetchMock.mockResolvedValueOnce(json({ ok: true, row: null }))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY, stuffing: CONFIRMED })} />)
    await userEvent.click(screen.getByRole('radio', { name: 'We collect' }))
    await waitFor(() => expect(h.onClose).toHaveBeenCalled())
    expect(h.onReload).toHaveBeenCalled()
  })

  it('the menu closes an open row with a reason', async () => {
    const h = handlers()
    fetchMock.mockResolvedValueOnce(json({ ok: true, row: ssRow({ rowKey: KEY, finished: 'closed', closedReason: 'Contract moved', tab: 'done' }) }))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY })} />)
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Close row', 'Match an SS'])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Close row' }))
    await userEvent.click(screen.getByRole('combobox', { name: 'Reason' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Other…' }))
    const confirm = screen.getByRole('button', { name: 'Close row' })
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Other reason'), 'Contract moved')
    await userEvent.click(confirm)
    await waitFor(() => expect(screen.getByText('Closed · Contract moved')).toBeInTheDocument())
    expect(patches().map(p => p.body)).toEqual([{ action: 'close', rowKey: KEY, reason: 'Contract moved' }])

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getAllByRole('menuitem').map(m => m.textContent)).toEqual(['Reopen'])
  })

  it('Match an SS lists the unlinked SS by name and links the one picked', async () => {
    const h = handlers()
    fetchMock
      .mockResolvedValueOnce(json({ candidates: [
        { id: 'ss-1', label: 'MSKU2222222', receivedOn: '2026-12-19' },
        { id: 'ss-2', label: 'SAG-012001/26', receivedOn: '2026-12-18' },
      ] }))
      .mockResolvedValueOnce(json({ ok: true, row: ssRow({ rowKey: KEY, ssReceived: 1 }) }))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY })} />)
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Match an SS' }))
    await userEvent.click(await screen.findByRole('radio', { name: 'SAG-012001/26 · received 18/12' }))
    await userEvent.click(screen.getByRole('button', { name: 'Match' }))
    await waitFor(() => expect(h.onRowChange).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/ss-tracker/ss-candidates?rowKey=${encodeURIComponent(KEY)}&lab=lab1`)
    expect(patches().map(p => p.body)).toEqual([{ action: 'match_ss', rowKey: KEY, ssSampleId: 'ss-2' }])
    // A matched SS can count on another leg of the contract: the page reads every row again.
    expect(h.onReload).toHaveBeenCalled()
  })

  it('shows Already linked when the SS was linked in between, and reloads', async () => {
    const h = handlers()
    fetchMock
      .mockResolvedValueOnce(json({ candidates: [{ id: 'ss-1', label: 'MSKU2222222', receivedOn: '2026-12-19' }] }))
      .mockResolvedValueOnce(json({ error: 'already_linked' }, 409))
    render(<Harness h={h} initial={ssRow({ rowKey: KEY })} />)
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Match an SS' }))
    await userEvent.click(await screen.findByRole('radio', { name: 'MSKU2222222 · received 19/12' }))
    await userEvent.click(screen.getByRole('button', { name: 'Match' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Already linked')
    expect(h.onReload).toHaveBeenCalled()
  })

  it('closes on Escape, with the focus on the close button from the start', async () => {
    const h = handlers()
    render(<Harness h={h} initial={ssRow({ rowKey: KEY })} />)
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(h.onClose).toHaveBeenCalledTimes(1)
  })

  it('Escape first closes an open form, then the drawer', async () => {
    const h = handlers()
    render(<Harness h={h} initial={ssRow({ rowKey: KEY })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Type stuffing date' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByLabelText('Date')).toBeNull()
    expect(h.onClose).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(h.onClose).toHaveBeenCalledTimes(1)
  })

  it('read-only view disables every action', () => {
    render(<Harness h={handlers()} readOnly initial={ssRow({ rowKey: KEY, stuffing: CONFIRMED, nextStep: 'send', nextNth: { stuffing: 2, send_ss: 1 } })} />)
    const drawer = screen.getByRole('complementary')
    const actions = within(drawer).getAllByRole('button').filter(b => b.getAttribute('aria-label') !== 'Close')
    expect(actions.map(b => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Edit', 'Ask to send the SS', 'Ask again (2nd)', 'Type stuffing date', 'More actions',
    ])
    for (const b of actions) expect(b).toBeDisabled()
    for (const radio of within(drawer).getAllByRole('radio')) expect(radio).toBeDisabled()
  })
})
