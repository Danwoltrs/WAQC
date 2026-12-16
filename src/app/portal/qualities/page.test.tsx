// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import PortalQualitiesPage from './page'

const replace = vi.fn()
let search = 'company=c1&period=crop-2026'
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/portal/qualities',
  useSearchParams: () => new URLSearchParams(search),
}))
const portalFetch = vi.fn()
let companyId = 'c1'
vi.mock('@/components/portal/portal-context', () => ({
  usePortal: () => ({ fetch: portalFetch, company: { id: companyId, name: 'X', handle: companyId } }),
  PortalNotice: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}))

const P1 = { key: 'crop-2026', label: 'Crop 26/27', start: 'a', end: 'b' }
const q = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: `Q-${id}`, origin: 'Brazil', versionNo: 3, scheduled: null, certificates: 10,
  pssApprovedPct: 95, ssApprovedPct: 80, ...over,
})
const body = (qualities: unknown[]) => ({ period: P1, periods: [P1], qualities })
const ok = (b: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(b) } as Response)

beforeEach(() => { search = 'company=c1&period=crop-2026'; companyId = 'c1'; replace.mockReset(); portalFetch.mockReset() })
afterEach(cleanup)

describe('Qualities page', () => {
  it('opens straight on the table, grouped by origin, with no cards above it', async () => {
    portalFetch.mockImplementation(() => ok(body([q('a'), q('b', { origin: 'Colombia' })])))
    render(<PortalQualitiesPage />)
    await screen.findByText('Q-a')
    expect(screen.queryByText('approved')).toBeNull()
    for (const origin of ['Brazil', 'Colombia']) expect(screen.getAllByText(origin)).toHaveLength(1)
    for (const h of ['Quality', 'Version', 'Certificates', 'PSS approved', 'SS approved']) expect(screen.getByText(h)).toBeTruthy()
  })

  it('shows the scheduled badge, dash for null version, and dash for null percentages', async () => {
    portalFetch.mockImplementation(() => ok(body([
      q('a', { versionNo: 3, scheduled: { versionNo: 4, effectiveFrom: '2027-09-01' } }),
      q('b', { versionNo: null, pssApprovedPct: null }),
    ])))
    render(<PortalQualitiesPage />)
    await screen.findByText('v4 from 1 Sep 2027')
    const row = screen.getByText('Q-b').closest('tr')!
    const cells = row.querySelectorAll('td')
    expect(cells[2].textContent).toBe('-')
    expect(cells[4].textContent).toBe('-')
    expect((cells[4] as HTMLElement).style.color).toBe('')
  })

  it('links rows keeping company and period, and colours the bands', async () => {
    portalFetch.mockImplementation(() => ok(body([q('a', { pssApprovedPct: 95, ssApprovedPct: 60 }), q('b', { pssApprovedPct: 75 })])))
    render(<PortalQualitiesPage />)
    const link = (await screen.findByText('Q-a')).closest('a')!
    const href = link.getAttribute('href')!
    expect(href.startsWith('/portal/qualities/a?')).toBe(true)
    const p = new URLSearchParams(href.split('?')[1])
    expect(p.get('company')).toBe('c1')
    expect(p.get('period')).toBe('crop-2026')
    const cellsA = screen.getByText('Q-a').closest('tr')!.querySelectorAll('td')
    expect((cellsA[4] as HTMLElement).style.color).toBe('rgb(85, 107, 47)')
    expect((cellsA[5] as HTMLElement).style.color).toBe('rgb(239, 68, 68)')
    const cellsB = screen.getByText('Q-b').closest('tr')!.querySelectorAll('td')
    expect((cellsB[4] as HTMLElement).style.color).toBe('rgb(169, 164, 84)')
  })

  it('labels each quality with its laboratory', async () => {
    portalFetch.mockImplementation(() => ok(body([q('a', { labName: 'W&A Santos' }), q('b', { labName: 'W&A Buenaventura' })])))
    render(<PortalQualitiesPage />)
    await screen.findByText('Q-a')
    expect(screen.getByText('Laboratory')).toBeTruthy()
    expect(screen.getByText('Q-a').closest('tr')!.querySelectorAll('td')[1].textContent).toBe('W&A Santos')
    expect(screen.getByText('Q-b').closest('tr')!.querySelectorAll('td')[1].textContent).toBe('W&A Buenaventura')
  })

  it('shows the empty state', async () => {
    portalFetch.mockImplementation(() => ok(body([])))
    render(<PortalQualitiesPage />)
    await screen.findByText('No qualities are set up for this company yet.')
  })

  it('shows loading after a company switch until the new data arrives', async () => {
    portalFetch.mockImplementation(() => ok(body([q('a')])))
    const { rerender } = render(<PortalQualitiesPage />)
    await screen.findByText('Q-a')
    let resolve!: (v: Response) => void
    portalFetch.mockImplementation(() => new Promise<Response>(r => { resolve = r }))
    companyId = 'c2'
    rerender(<PortalQualitiesPage />)
    expect(screen.queryByText('Q-a')).toBeNull()
    expect(screen.getByText('Loading...')).toBeTruthy()
    resolve({ ok: true, status: 200, json: () => Promise.resolve(body([q('z')])) } as Response)
    await waitFor(() => expect(screen.getByText('Q-z')).toBeTruthy())
  })
})
