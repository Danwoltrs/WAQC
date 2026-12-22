import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpenLotRow, TodayData } from '@/lib/dashboard/today'

vi.mock('@/components/samples/sample-intake-form', () => ({
  SampleIntakeForm: ({ onSuccess }: { onSuccess: (nr: string) => void }) => <button onClick={() => onSuccess('x')}>save the sample</button>,
}))
vi.mock('./dashboard-scan-dialog', () => ({ DashboardScanDialog: () => null }))

import { TodayView } from './today-view'

const lot = (i: number, over: Partial<OpenLotRow> = {}): OpenLotRow => ({
  id: `id-${i}`, label: `SMP ${i}`, sampleType: 'pss', client: 'Ahold', quality: 'NY 2/3', seller: 'Eisa', stage: 'cup', nextStep: 'Cupping, 1 of 3 done', waitingDays: 1, ...over,
})
const outcome = (decided: number, rejected: number) => ({ decided, rejected, approved: decided - rejected, approvalRate: decided ? Math.round(((decided - rejected) / decided) * 100) : null, medianDays: 1.2 })
const decidedLot = (id: string, onDay: string, rejected = false) => ({ lotId: id, certificateSampleId: id, label: id, sampleType: 'pss', client: 'Ahold', quality: 'NY 2/3', seller: 'Eisa', rejected, reason: rejected ? 'Moisture' : null, day: onDay })
const recent = {
  decided: [decidedLot('W1', '2026-12-18'), decidedLot('W2', '2026-12-15', true), decidedLot('M1', '2026-12-14'), decidedLot('M2', '2026-11-22')],
  week: { days: [{ week: '2026-12-15', approved: 0, rejected: 1 }, { week: '2026-12-21', approved: 0, rejected: 0 }], now: outcome(2, 1), before: outcome(5, 0) },
  month: { days: [{ week: '2026-11-22', approved: 1, rejected: 0 }, { week: '2026-12-21', approved: 0, rejected: 0 }], now: outcome(4, 1), before: outcome(0, 0) },
}
const day = (over: Partial<TodayData> = {}): TodayData => ({
  lab: { id: 'santos', city: 'Santos' }, date: '2026-12-21', readOnly: false, canSeeAllLabs: true,
  open: { ok: true, data: [lot(1, { stage: 'assign', nextStep: 'Assign cuppers', waitingDays: 6 }), ...Array.from({ length: 22 }, (_, i) => lot(i + 2))] },
  decidedToday: { ok: true, data: [
    { lotId: 'd1', certificateSampleId: 'd1', label: 'BR-037789/26', sampleType: 'pss', client: 'Dunkin', quality: 'Fine Cup', seller: 'Cooxupé', rejected: false, reason: null, day: '2026-12-21' },
    { lotId: 'd2', certificateSampleId: 'd2', label: 'R-SAK-012047/26', sampleType: 'pss', client: 'Ahold', quality: 'NY 2/3', seller: 'Eisa', rejected: true, reason: 'Quakers', day: '2026-12-21' },
  ] },
  recent: { ok: true, data: recent },
  toSend: { ok: true, data: { waitingDays: [3, 0] } }, tins: { ok: true, data: 0 }, syncIssues: { ok: true, data: 0 }, rejectedPss: { ok: true, data: [] }, standby: null,
  weeks: { ok: true, data: { weeks: [{ week: '2026-12-14', approved: 30, rejected: 2 }, { week: '2026-12-21', approved: 6, rejected: 1 }], outcome: { decided: 39, approved: 36, rejected: 3, approvalRate: 92, medianDays: 1.6 }, lotsAWeek: 32 } },
  ...over,
})

let answer: (url: string) => TodayData | Promise<TodayData>
const calls = () => vi.mocked(fetch).mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/api/dashboard/today'))
beforeEach(() => {
  answer = () => day()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (String(url).startsWith('/api/samples/check-cards-printed')) return { ok: true, json: async () => ({ hasCardsPrinted: true }) }
    const body = await answer(String(url))
    return { ok: true, status: 200, json: async () => body }
  }))
})
afterEach(() => vi.unstubAllGlobals())

const lots = () => screen.getByRole('region', { name: 'Lots' })
const close = () => screen.getByRole('region', { name: 'Before you close the day' })

describe('TodayView', () => {
  it('shows the All labs button to Santos staff only', async () => {
    const { unmount } = render(<TodayView labId={null} />)
    expect(await screen.findByRole('link', { name: 'All labs' })).toHaveAttribute('href', '/dashboard/all-labs')
    unmount()
    answer = () => day({ canSeeAllLabs: false, lab: { id: 'bun', city: 'Buenaventura' } })
    render(<TodayView labId={null} />)
    expect(await screen.findByText('Buenaventura, Monday 21 December')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'All labs' })).toBeNull()
    expect(screen.getByRole('button', { name: 'New sample' })).toBeInTheDocument()
  })

  it('another laboratory is view only: no buttons and nothing to click through', async () => {
    answer = () => day({ readOnly: true, lab: { id: 'bun', city: 'Buenaventura' } })
    render(<TodayView labId="bun" />)
    expect(await screen.findByText('View only')).toBeInTheDocument()
    expect(calls()[0]).toBe('/api/dashboard/today?lab=bun')
    expect(screen.getByRole('heading', { level: 1, name: 'Buenaventura' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New sample' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Scan cards' })).toBeNull()
    expect(within(lots()).queryAllByRole('link')).toEqual([])
    expect(within(close()).queryAllByRole('link')).toEqual([])
    expect(within(screen.getByRole('region', { name: 'Where the lots are' })).queryAllByRole('link')).toEqual([])
  })

  it('opens a waiting lot as a sample and a decided one as its certificate', async () => {
    render(<TodayView labId={null} />)
    expect(await screen.findByRole('link', { name: 'SMP 1' })).toHaveAttribute('href', '/samples/qc?open=id-1')
    expect(screen.getByRole('link', { name: 'R-SAK-012047/26' })).toHaveAttribute('href', '/certificates?open=d2')
    expect(screen.getByText('Rejected: Quakers')).toBeInTheDocument()
  })

  it('nine rows, then all of them', async () => {
    render(<TodayView labId={null} />)
    await screen.findByText('SMP 1')
    expect(screen.queryByText('SMP 10')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show all 23' }))
    expect(screen.getByText('SMP 23')).toBeInTheDocument()
  })

  it('a stage filters the list, and clicking it again clears it', async () => {
    render(<TodayView labId={null} />)
    const stage = await screen.findByRole('button', { name: /^To assign/ })
    fireEvent.click(stage)
    expect(stage).toHaveAttribute('aria-pressed', 'true')
    expect(within(lots()).getByText('SMP 1')).toBeInTheDocument()
    expect(within(lots()).queryByText('SMP 2')).toBeNull()
    expect(within(lots()).queryByText('BR-037789/26')).toBeNull()
    fireEvent.click(stage)
    expect(within(lots()).getByText('SMP 2')).toBeInTheDocument()
  })

  it('Week and Month change what was decided, and leave the open lots alone', async () => {
    render(<TodayView labId={null} />)
    await screen.findByText('SMP 1')
    fireEvent.click(screen.getByRole('radio', { name: 'Week' }))
    expect(within(lots()).getByText('Decided in the last 7 days')).toBeInTheDocument()
    expect(within(lots()).getByText('W1')).toBeInTheDocument()
    expect(within(lots()).getByText('15 Dec')).toBeInTheDocument()
    expect(within(lots()).queryByText('M1')).toBeNull()
    expect(within(lots()).queryByText('BR-037789/26')).toBeNull()
    expect(within(lots()).getByText('SMP 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Decided in 7 days/ })).toHaveTextContent('1 approved, 1 rejected')
    const card = within(screen.getByRole('region', { name: 'Last 7 days' }))
    expect(card.getByText('50%')).toBeInTheDocument()
    expect(card.getByText('The 7 days before: 5 lots, 100% approved')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Month' }))
    expect(within(lots()).getByText('M2')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Last 30 days' })).getByText('The 30 days before: nothing decided')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Today' }))
    expect(within(lots()).getByText('BR-037789/26')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Last 12 weeks' })).toBeInTheDocument()
    expect(calls()).toHaveLength(1)
  })

  it('a long month shows nine decided lots, then all of them', async () => {
    const many = Array.from({ length: 30 }, (_, i) => decidedLot(`D${i + 1}`, '2026-12-01'))
    answer = () => day({ recent: { ok: true, data: { ...recent, decided: many } } })
    render(<TodayView labId={null} />)
    await screen.findByText('SMP 1')
    fireEvent.click(screen.getByRole('radio', { name: 'Month' }))
    expect(screen.queryByText('D10')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show all 30' }))
    expect(screen.getByText('D30')).toBeInTheDocument()
  })

  it('Week works on another laboratory too, and says when it could not load', async () => {
    answer = () => day({ readOnly: true, lab: { id: 'bun', city: 'Buenaventura' }, recent: { ok: false } })
    render(<TodayView labId="bun" />)
    await screen.findByText('View only')
    fireEvent.click(screen.getByRole('radio', { name: 'Week' }))
    expect(within(lots()).getByText('Could not load the decided lots.')).toBeInTheDocument()
    expect(screen.getByText('Could not load the last 7 days.')).toBeInTheDocument()
  })

  it('leaves zero rows out of the closing list, and names a single rejected PSS', async () => {
    answer = () => day({ rejectedPss: { ok: true, data: [{ certificateSampleId: 'r', label: 'R-SAK-1/26', client: 'Ahold', days: 6 }] } })
    render(<TodayView labId={null} />)
    await screen.findByText('SMP 1')
    expect(within(close()).queryByText('Tins to label')).toBeNull()
    expect(within(close()).getByRole('link', { name: /Certificates to send/ })).toHaveAttribute('href', '/certificates')
    expect(within(close()).getByRole('link', { name: /Rejected PSS, no new sample yet/ })).toHaveAttribute('href', '/certificates?open=r')
    expect(within(close()).getByText('Ahold R-SAK-1/26, 6 days')).toBeInTheDocument()
  })

  it('several rejected PSS open as a list', async () => {
    answer = () => day({ rejectedPss: { ok: true, data: ['a', 'b'].map((id) => ({ certificateSampleId: id, label: `R-${id}`, client: 'Ahold', days: 2 })) } })
    render(<TodayView labId={null} />)
    fireEvent.click(await screen.findByRole('button', { name: /Rejected PSS, no new sample yet/ }))
    expect(within(close()).getByRole('link', { name: /R-b/ })).toHaveAttribute('href', '/certificates?open=b')
  })

  it('one part that failed says so and leaves the rest', async () => {
    answer = () => day({ open: { ok: false }, tins: { ok: false } })
    render(<TodayView labId={null} />)
    expect(await screen.findByText('BR-037789/26')).toBeInTheDocument()
    expect(within(lots()).getByText('Could not load the open lots.')).toBeInTheDocument()
    expect(within(close()).getByText('Tins to label: could not load.')).toBeInTheDocument()
    fireEvent.click(within(lots()).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(calls()).toHaveLength(2))
  })

  it('a quiet day says nothing is waiting, and an empty lab shows no made-up rate', async () => {
    answer = () => day({
      open: { ok: true, data: [] }, decidedToday: { ok: true, data: [] }, toSend: { ok: true, data: { waitingDays: [] } },
      weeks: { ok: true, data: { weeks: [], outcome: { decided: 0, approved: 0, rejected: 0, approvalRate: null, medianDays: null }, lotsAWeek: 0 } },
    })
    render(<TodayView labId={null} />)
    expect(await within(await screen.findByRole('region', { name: 'Lots' })).findByText('Nothing waiting')).toBeInTheDocument()
    expect(within(close()).getByText('Nothing left to close')).toBeInTheDocument()
    expect(screen.queryByText(/NaN|null|0%/)).toBeNull()
  })

  it('ignores the late answer of the laboratory shown before', async () => {
    let late!: (d: TodayData) => void
    answer = (url) => (url.includes('lab=a') ? new Promise((r) => { late = r }) : day({ readOnly: true, lab: { id: 'b', city: 'Guatemala City' } }))
    const { rerender } = render(<TodayView labId="a" />)
    await waitFor(() => expect(late).toBeDefined())
    rerender(<TodayView labId="b" />)
    await screen.findByRole('heading', { level: 1, name: 'Guatemala City' })
    await act(async () => late(day({ readOnly: true, lab: { id: 'a', city: 'Buenaventura' } })))
    expect(screen.getByRole('heading', { level: 1, name: 'Guatemala City' })).toBeInTheDocument()
  })

  it('reloads after a new sample and when the tab comes back', async () => {
    render(<TodayView labId={null} />)
    await screen.findByText('SMP 1')
    fireEvent.click(screen.getByRole('button', { name: 'New sample' }))
    fireEvent.click(await screen.findByRole('button', { name: 'save the sample' }))
    await waitFor(() => expect(calls()).toHaveLength(2))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(calls()).toHaveLength(3))
    expect(screen.getByText('SMP 1')).toBeInTheDocument()
  })

  it('reads the weeks out by keyboard, and as a table', async () => {
    render(<TodayView labId={null} />)
    const chart = await screen.findByRole('group', { name: /Lots decided per week/ })
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(screen.getByText('Week of 21 Dec: 6 approved, 1 rejected')).toBeInTheDocument()
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(screen.getByText('Week of 14 Dec: 30 approved, 2 rejected')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Lots decided per week' })).toBeInTheDocument()
  })
})
