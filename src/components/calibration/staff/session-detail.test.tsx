import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:') } }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('./api', () => ({ staffApi: vi.fn(), guestUrl: (c: string) => `https://x/${c}` }))
vi.mock('./lot-list', () => ({ LotList: () => <div>lots</div> }))
vi.mock('./cards-dialog', () => ({ CardsDialog: () => null }))
vi.mock('./company-requests', () => ({ CompanyRequests: () => null }))
vi.mock('./session-form-dialog', () => ({ CUP_LAYOUT_LABEL: { single: 'Single' }, SessionFormDialog: () => null, sessionFormFrom: () => ({}) }))
vi.mock('../results/results-view', () => ({ ResultsView: () => null }))
vi.mock('./sample-dialogs', () => ({
  emptySampleText: () => ({}),
  GradingDialog: () => null,
  SampleDialog: ({ open, onSubmit }: { open: boolean; onSubmit: (v: unknown, p: unknown[]) => Promise<void> }) =>
    open ? <button onClick={() => void onSubmit({ name: 'A' }, [{ id: 1 }])}>save lot</button> : null,
}))
import { staffApi } from './api'
import { SessionDetailView } from './session-detail'

const mocked = staffApi as unknown as ReturnType<typeof vi.fn>
const detail = {
  session: { id: 'S1', status: 'open', code: 'ABC', blind: false, active_flight: 1, form: { name: 'F' }, cups_per_sample: 5, cup_layout: 'single', session_date: '2026-12-18', location: 'X' },
  slug: 'rich-2026-12-18',
  companies: [], samples: [], participants: [], progress: [], per_sample: [], score_count: 0,
}
const photoCalls = () => mocked.mock.calls.filter((c) => c[0] === '/api/calibration/sessions/S1/photos').length

beforeEach(() => {
  vi.useFakeTimers()
  mocked.mockReset()
  mocked.mockImplementation(async (path: string) => (path.endsWith('/photos') ? { photos: {} } : path.endsWith('/samples') ? { created: ['L1'] } : detail))
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
})
afterEach(() => vi.useRealTimers())

describe('SessionDetailView label photos', () => {
  it('fetches the photos once and not again on the 10 second poll', async () => {
    render(<SessionDetailView id="S1" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(photoCalls()).toBe(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(35_000) })
    const detailCalls = mocked.mock.calls.filter((c) => c[0] === '/api/calibration/sessions/S1').length
    expect(detailCalls).toBeGreaterThan(2)
    expect(photoCalls()).toBe(1)
  })

  it('fetches them again after a lot is saved with photos', async () => {
    render(<SessionDetailView id="S1" />)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    fireEvent.click(screen.getByRole('button', { name: /add lot/i }))
    fireEvent.click(screen.getByRole('button', { name: 'save lot' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(photoCalls()).toBe(2)
  })
})
