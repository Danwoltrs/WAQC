import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AllLabsData } from '@/lib/dashboard/all-labs'
import { AllLabsView } from './all-labs-view'

const outcome = (decided: number, rejected: number, medianDays: number | null = 1.8) => ({
  decided, rejected, approved: decided - rejected, approvalRate: decided ? Math.round(((decided - rejected) / decided) * 100) : null, medianDays,
})
const data = (over: Partial<AllLabsData> = {}): AllLabsData => ({
  period: '12w', received: { now: 541, before: 487 }, outcome: { now: outcome(524, 36), before: outcome(480, 43, 2.4) },
  weeks: [{ week: '2026-12-14', approved: 40, rejected: 3 }, { week: '2026-12-21', approved: 6, rejected: 1 }],
  labs: [
    { id: 'santos', city: 'Santos', open: 23, ...outcome(412, 25) }, { id: 'bun', city: 'Buenaventura', open: 6, ...outcome(61, 5) },
    { id: 'peru', city: 'Peru', open: 0, ...outcome(0, 0, null) }, { id: null, city: 'No laboratory', open: 0, ...outcome(1, 0) },
  ],
  clients: [
    { id: 'a', name: 'Rothfos', lots: 12, bags: 3840, approvalRate: 75, mainReason: 'Quakers' },
    { id: 'b', name: 'Ahold', lots: 200, bags: 64000, approvalRate: 96, mainReason: null },
  ],
  reasons: [{ label: 'Quakers', count: 20 }, { label: 'Moisture', count: 16 }],
  ...over,
})

let answer: (url: string) => AllLabsData | Promise<AllLabsData>
const urls = () => vi.mocked(fetch).mock.calls.map((c) => String(c[0]))
beforeEach(() => {
  answer = () => data()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = await answer(String(url))
    return { ok: true, status: 200, json: async () => body }
  }))
})
afterEach(() => vi.unstubAllGlobals())
const row = (name: string) => screen.getByText(name).closest('tr')!

describe('AllLabsView', () => {
  it('opens a laboratory to look at, and your own as the main page', async () => {
    render(<AllLabsView ownLabId="santos" />)
    expect(await screen.findByRole('link', { name: 'Buenaventura' })).toHaveAttribute('href', '/?lab=bun')
    expect(screen.getByRole('link', { name: 'Santos' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('link', { name: 'No laboratory' })).toBeNull()
    expect(within(row('Peru')).getAllByText('–')).toHaveLength(2)
  })

  it('shows the totals against the period before', async () => {
    render(<AllLabsView ownLabId="santos" />)
    const totals = within(await screen.findByRole('region', { name: 'Totals' }))
    expect(totals.getByText('541')).toBeInTheDocument()
    expect(totals.getByText('487 in the 12 weeks before')).toBeInTheDocument()
    expect(totals.getByText('488 approved, 36 rejected')).toBeInTheDocument()
    expect(totals.getByText('93%')).toBeInTheDocument()
    expect(totals.getByText('2.4 days before')).toBeInTheDocument()
  })

  it('asks for the period picked, and a late answer for the old one changes nothing', async () => {
    let late!: (d: AllLabsData) => void
    answer = (url) => (url.includes('12w') ? new Promise((r) => { late = r }) : data({ period: '4w', received: { now: 99, before: 1 } }))
    render(<AllLabsView ownLabId="santos" />)
    await waitFor(() => expect(late).toBeDefined())
    fireEvent.click(screen.getByRole('radio', { name: '4 weeks' }))
    expect(await screen.findByText('99')).toBeInTheDocument()
    expect(urls()).toEqual(['/api/dashboard/all-labs?period=12w', '/api/dashboard/all-labs?period=4w'])
    await act(async () => late(data()))
    expect(screen.getByText('99')).toBeInTheDocument()
    expect(screen.queryByText('541')).toBeNull()
  })

  it('a client under 80% has a red bar', async () => {
    render(<AllLabsView ownLabId="santos" />)
    await screen.findByText('Rothfos')
    expect(row('Rothfos').querySelector('[data-low]')).not.toBeNull()
    expect(row('Ahold').querySelector('[data-low]')).toBeNull()
  })

  it('an empty period says so, with no made-up rate', async () => {
    answer = () => data({ received: { now: 0, before: 0 }, outcome: { now: outcome(0, 0, null), before: outcome(0, 0, null) }, clients: [], reasons: [] })
    render(<AllLabsView ownLabId="santos" />)
    expect(await screen.findByText('Nothing decided in this period')).toBeInTheDocument()
    expect(screen.getByText('No lot was rejected in this period')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/NaN|null|undefined/)
  })

  it('a failed read says so and can be tried again', async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) } as any)
    render(<AllLabsView ownLabId="santos" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('541')).toBeInTheDocument()
  })
})
