import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ssRow } from '@/lib/ss-tracker/__fixtures__/ss-row'
import type { SsRow } from '@/lib/ss-tracker/types'

const auth = vi.hoisted(() => ({ profile: { laboratory_id: 'lab-santos', qc_role: 'lab_quality_manager', is_global_admin: false } }))
vi.mock('@/components/providers/auth-provider', () => ({ useAuth: () => auth }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: async () => ({
          data: [
            { id: 'lab-bue', name: 'Wolthers Colombia', city: 'Buenaventura', type: 'lab' },
            { id: 'lab-santos', name: 'Wolthers & Associates', city: 'Santos', type: 'hq' },
          ],
          error: null,
        }),
      }),
    }),
  },
}))

import { SsTrackerPage } from './ss-tracker-page'
import { HOVER_DELAY_MS } from './use-hover-card'

const TODAY = '2026-12-21'
const ROWS: SsRow[] = [
  ssRow({ rowKey: 'a', contractLabel: 'A-1', tab: 'ask' }),
  ssRow({ rowKey: 'b', contractLabel: 'B-1', tab: 'ask', containerNumbers: ['MSKU7654321'] }),
  ssRow({ rowKey: 'c', contractLabel: 'C-1', tab: 'waiting' }),
  ssRow({ rowKey: 'd', contractLabel: 'D-1', tab: 'done' }),
]

const ok = (over: Partial<{ rows: SsRow[]; labId: string | null; readOnly: boolean }> = {}) =>
  new Response(JSON.stringify({ rows: ROWS, labId: 'lab-santos', readOnly: false, today: TODAY, ...over }), { status: 200 })

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => ok())
  vi.stubGlobal('fetch', fetchMock)
  window.history.replaceState(null, '', '/samples/ss-tracker')
})
afterEach(() => vi.unstubAllGlobals())

const bodyRows = () => screen.getAllByRole('row').slice(1)
const contracts = () => bodyRows().map(r => within(r).getAllByRole('cell')[2].textContent)

describe('SsTrackerPage', () => {
  it('loads the rows, counts each tab and lists the open rows under All', async () => {
    const user = userEvent.setup()
    render(<SsTrackerPage />)
    await waitFor(() => expect(contracts()).toEqual(['A-1', 'B-1', 'C-1']))
    expect(fetchMock).toHaveBeenCalledWith('/api/ss-tracker')
    expect(screen.getByRole('radio', { name: 'To ask 2' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'All 3' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Done 1' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'To ask 2' }))
    expect(contracts()).toEqual(['A-1', 'B-1'])
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'msku7654321')
    expect(contracts()).toEqual(['B-1'])
    expect(screen.getByRole('radio', { name: 'To ask 1' })).toBeInTheDocument()
  })

  it('shows the error with a Retry that loads again', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Could not load the SS tracker' }), { status: 500 }))
    render(<SsTrackerPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the SS tracker')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(contracts()).toEqual(['A-1', 'B-1', 'C-1']))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('counts the ticked rows on Ask selected, which stays off at none and in a read-only lab view', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    expect(screen.getByRole('button', { name: 'Ask selected (0)' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Select A-1' }))
    expect(screen.getByRole('button', { name: 'Ask selected (1)' })).toBeEnabled()
    unmount()

    fetchMock.mockResolvedValueOnce(ok({ labId: 'lab-bue', readOnly: true }))
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    expect(screen.getByRole('button', { name: 'Ask selected (0)' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Select A-1' })).toBeDisabled()
  })

  it('reads ?lab= from the address bar and sets it when the Lab filter changes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/samples/ss-tracker?lab=lab-santos')
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    expect(fetchMock).toHaveBeenLastCalledWith('/api/ss-tracker?lab=lab-santos')
    await user.click(await screen.findByRole('combobox', { name: 'Lab' }))
    await user.click(await screen.findByRole('option', { name: 'Buenaventura' }))
    await waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith('/api/ss-tracker?lab=lab-bue'))
    expect(window.location.search).toBe('?lab=lab-bue')
  })

  it('exports the current view as ss-tracker-<today>.csv', async () => {
    const user = userEvent.setup()
    const { createObjectURL, revokeObjectURL } = URL
    const blobs: Blob[] = []
    URL.createObjectURL = (b: Blob) => { blobs.push(b); return 'blob:x' }
    URL.revokeObjectURL = () => {}
    const clicked: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download) })
    try {
      render(<SsTrackerPage />)
      await waitFor(() => expect(bodyRows()).toHaveLength(3))
      await user.click(screen.getByRole('radio', { name: 'Waiting reply 1' }))
      await user.click(screen.getByRole('button', { name: 'Export' }))
      expect(clicked).toEqual([`ss-tracker-${TODAY}.csv`])
      const text = await new Promise<string>(resolve => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsText(blobs[0])
      })
      expect(text.split('\r\n')).toHaveLength(2)
      expect(text).toContain('C-1')
    } finally {
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = revokeObjectURL
      click.mockRestore()
    }
  })

  it('a row click opens its drawer; Escape closes it and puts the focus back on the row', async () => {
    const user = userEvent.setup()
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    await user.click(rowOf('B-1'))
    expect(screen.getByRole('complementary', { name: 'Contract B-1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus()
    expect(rowOf('B-1')).toHaveAttribute('aria-current', 'true')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(rowOf('B-1')).toHaveFocus()
  })

  it('a change saved in the drawer shows in the table without reading every row again', async () => {
    const user = userEvent.setup()
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    const saved = ssRow({
      ...ROWS[0], tab: 'check',
      stuffing: { date: '2026-12-20', time: null, place: null, source: 'typed', confirmedByName: 'Anderson', confirmedAt: '2026-12-21T12:00:00Z' },
    })
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, row: saved }), { status: 200 }))
    await user.click(rowOf('A-1'))
    await user.click(screen.getByRole('button', { name: 'Type stuffing date' }))
    await user.type(screen.getByLabelText('Date'), '20/12')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(rowOf('A-1')).toHaveTextContent('20/12 · collect or send?'))
    expect(fetchMock).toHaveBeenLastCalledWith('/api/ss-tracker/row?lab=lab-santos', expect.objectContaining({ method: 'PATCH' }))
    expect(fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/ss-tracker?') || url === '/api/ss-tracker')).toHaveLength(1)
  })

  it('Ask selected opens the composer for the ticked rows; a send reads the rows again and unticks them', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith('/api/ss-tracker/requests')) return ok()
      const body = JSON.parse(String(init!.body))
      if (body.action === 'send') return new Response(JSON.stringify({ ok: true, batchId: 'b1', nth: 1 }), { status: 200 })
      return new Response(JSON.stringify({
        shipperId: 'sh1', shipperName: 'Eisa', clientName: 'Ahold', kind: 'stuffing', nth: 1, lang: 'en',
        to: ['ana@eisa.com.br'], cc: [], greeting: 'Ana', subject: 'Stuffing date', html: '<p>Dear Ana,</p>', text: '',
        noTaggedContacts: false, rowKeys: body.rowKeys,
      }), { status: 200 })
    })
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    await user.click(screen.getByRole('checkbox', { name: 'Select A-1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select C-1' }))
    await user.click(screen.getByRole('button', { name: 'Ask selected (2)' }))

    expect(await screen.findByRole('heading', { name: 'Ask Eisa for the stuffing date' })).toBeInTheDocument()
    const posts = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/ss-tracker/requests'))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0][0]).toBe('/api/ss-tracker/requests?lab=lab-santos')
    expect(JSON.parse(String(posts()[0][1].body))).toEqual({ action: 'preview', kind: 'stuffing', rowKeys: ['a', 'c'] })

    const loads = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/ss-tracker?') || url === '/api/ss-tracker')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send 1st request' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Send 1st request' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(loads()).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Ask selected (0)' })).toBeDisabled()
  })

  it('on They send, Ask selected asks the shipper to send the SS; on the other tabs for the stuffing date', async () => {
    const user = userEvent.setup()
    const rows = [...ROWS, ssRow({ rowKey: 'e', contractLabel: 'E-1', tab: 'send', nextStep: 'send' })]
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith('/api/ss-tracker/requests')) return ok({ rows })
      const body = JSON.parse(String(init!.body))
      return new Response(JSON.stringify({
        shipperId: 'sh1', shipperName: 'Eisa', clientName: 'Ahold', kind: body.kind, nth: 1, lang: 'en',
        to: ['ana@eisa.com.br'], cc: [], greeting: 'Ana', subject: 'Shipment sample', html: '<p>Dear Ana,</p>', text: '',
        noTaggedContacts: false, rowKeys: body.rowKeys,
      }), { status: 200 })
    })
    const previews = () => fetchMock.mock.calls
      .filter(([url]) => String(url).startsWith('/api/ss-tracker/requests'))
      .map(([, init]) => JSON.parse(String(init.body)))
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(4))
    await user.click(screen.getByRole('radio', { name: 'They send 1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select E-1' }))
    await user.click(screen.getByRole('button', { name: 'Ask selected (1)' }))
    expect(await screen.findByRole('heading', { name: 'Ask Eisa to send the SS' })).toBeInTheDocument()
    await waitFor(() => expect(previews()).toEqual([{ action: 'preview', kind: 'send_ss', rowKeys: ['e'] }]))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    // The same tick asked from All is a stuffing request.
    await user.click(screen.getByRole('radio', { name: 'All 4' }))
    await user.click(screen.getByRole('button', { name: 'Ask selected (1)' }))
    expect(await screen.findByRole('heading', { name: 'Ask Eisa for the stuffing date' })).toBeInTheDocument()
    await waitFor(() => expect(previews().at(-1)).toEqual({ action: 'preview', kind: 'stuffing', rowKeys: ['e'] }))
  })

  it("the drawer's ask opens the composer for its row; Cancel closes it and keeps the ticks", async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(async (url: string) => {
      if (!String(url).startsWith('/api/ss-tracker/requests')) return ok()
      return new Response(JSON.stringify({ error: 'Could not prepare the request' }), { status: 500 })
    })
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    await user.click(screen.getByRole('checkbox', { name: 'Select C-1' }))
    await user.click(rowOf('B-1'))
    await user.click(screen.getByRole('button', { name: 'Ask for stuffing date' }))
    expect(await screen.findByRole('heading', { name: 'Ask Eisa for the stuffing date' })).toBeInTheDocument()
    const preview = fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/ss-tracker/requests'))!
    expect(JSON.parse(String(preview[1].body)).rowKeys).toEqual(['b'])
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Ask selected (1)' })).toBeEnabled()
  })

  it('closing the composer after "the list changed" reads the rows again', async () => {
    const user = userEvent.setup()
    // On sys the SS of A-1 arrived after the page loaded: the server already counts it finished.
    const later = ROWS.map(r => (r.rowKey === 'a' ? ssRow({ ...r, tab: 'done', finished: 'received', finishedOn: TODAY }) : r))
    let gets = 0
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).startsWith('/api/ss-tracker/requests')) {
        return new Response(JSON.stringify({ error: 'finished_row' }), { status: 400 })
      }
      gets++
      return gets === 1 ? ok() : ok({ rows: later })
    })
    const loads = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/ss-tracker?') || url === '/api/ss-tracker')
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    await user.click(screen.getByRole('checkbox', { name: 'Select A-1' }))
    await user.click(screen.getByRole('button', { name: 'Ask selected (1)' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The list changed. Close and try again.')
    expect(loads()).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(loads()).toHaveLength(2))
    await waitFor(() => expect(contracts()).toEqual(['B-1', 'C-1']))
  })

  it('with the drawer open for a row, resting on that row shows no card, nor does closing the drawer', async () => {
    const user = userEvent.setup()
    render(<SsTrackerPage />)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    fireEvent.mouseEnter(rowOf('A-1'))
    await rest()
    expect(screen.getByRole('tooltip')).toHaveTextContent('A-1')
    // Opening the row hides its card.
    await user.click(rowOf('A-1'))
    expect(screen.getByRole('complementary', { name: 'Contract A-1' })).toBeInTheDocument()
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseLeave(rowOf('A-1'))
    fireEvent.mouseEnter(rowOf('A-1'))
    await rest()
    expect(screen.queryByRole('tooltip')).toBeNull()
    // Closing the drawer with the pointer still on the row does not pop the card back.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })
})

function rowOf(contract: string): HTMLElement {
  const row = bodyRows().find(r => within(r).getAllByRole('cell')[2].textContent === contract)
  if (!row) throw new Error(`no row ${contract}`)
  return row
}

/** The pointer rests a little longer than the hover card waits. */
const rest = () => act(() => new Promise(resolve => setTimeout(resolve, HOVER_DELAY_MS + 50)))
