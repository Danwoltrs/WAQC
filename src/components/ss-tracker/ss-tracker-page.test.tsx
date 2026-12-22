import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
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
})
