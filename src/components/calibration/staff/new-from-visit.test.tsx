import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const V = '11111111-1111-4111-8111-111111111111'
const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams('visit=' + V),
}))
vi.mock('./api', () => ({ staffApi: vi.fn() }))
import { staffApi } from './api'
import { NewFromVisit } from './new-from-visit'

const mocked = staffApi as unknown as ReturnType<typeof vi.fn>

beforeEach(() => {
  push.mockReset()
  mocked.mockReset()
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
})

describe('NewFromVisit', () => {
  it('fills the form from the visit and posts it with the trip ids', async () => {
    mocked.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/calibration/trip-draft')) {
        return { draft: { title: 'Cooxupé', session_date: '2026-12-19', location: 'Guaxupé', companies: [], trip_id: 'T1', trip_plan_item_id: V } }
      }
      if (path === '/api/calibration/forms') return { forms: [] }
      return { id: 'S1' }
    })
    render(<NewFromVisit />)
    const title = (await screen.findByLabelText(/title/i)) as HTMLInputElement
    expect(title.value).toBe('Cooxupé')
    fireEvent.click(screen.getByRole('button', { name: /create session/i }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/calibration/S1'))
    // the dialog closes after a create: that must not send the user to the list
    await new Promise((r) => setTimeout(r, 50))
    expect(push).not.toHaveBeenCalledWith('/calibration')
    const post = mocked.mock.calls.find((c) => c[0] === '/api/calibration/sessions')!
    const body = JSON.parse(post[1].body)
    expect(body.trip_plan_item_id).toBe(V)
    expect(body.trip_id).toBe('T1')
  })

  it('goes to the calibration list when the form is closed without creating', async () => {
    mocked.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/calibration/trip-draft')) {
        return { draft: { title: 'Cooxupé', session_date: '2026-12-19', location: 'Guaxupé', companies: [], trip_id: 'T1', trip_plan_item_id: V } }
      }
      return { forms: [] }
    })
    render(<NewFromVisit />)
    await screen.findByLabelText(/title/i)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/calibration'))
  })

  it('shows the server message and a way back when the draft fails', async () => {
    mocked.mockRejectedValue(new Error('That trip visit could not be found'))
    render(<NewFromVisit />)
    expect(await screen.findByText('That trip visit could not be found')).toBeTruthy()
    expect(screen.getByRole('link', { name: /calibration/i }).getAttribute('href')).toBe('/calibration')
  })
})
