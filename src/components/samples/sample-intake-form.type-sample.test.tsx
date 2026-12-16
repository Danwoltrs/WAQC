import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * A type sample is a reference lot: nobody has sold or shipped it, so the
 * wizard asks for no contract, seller, shipper, quantity or shipment month
 * (Daniel 2026-12-15: "just let us add type samples"). Only the laboratory
 * and the origin are needed, and both fill themselves.
 */

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'u-1', email: 'lab@wolthers.com' },
    profile: { id: 'u-1', email: 'lab@wolthers.com', qc_role: 'lab_personnel', laboratory_id: 'lab-1', is_global_admin: false },
  }),
}))

vi.mock('@/lib/supabase', () => {
  const chain: any = new Proxy({}, {
    get: (_t, prop) => (prop === 'maybeSingle' || prop === 'single'
      ? async () => ({ data: null, error: null })
      : prop === 'then' ? undefined : () => chain),
  })
  return { supabase: { from: () => chain } }
})

import { SampleIntakeForm } from './sample-intake-form'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let posted: Array<Record<string, any>>

function stubNetwork() {
  posted = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('/api/samples') && init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)))
      return json({ sample: { id: 's-new', tracking_number: 'SAN-01066/26', sample_type: 'type', offer_number: 'TS-0042/26' } }, 201)
    }
    if (url.startsWith('/api/laboratories')) {
      return json({ laboratories: [{ id: 'lab-1', name: 'Santos HQ', is_active: true, location: 'Santos, Brazil', country: 'Brazil' }] })
    }
    if (url.startsWith('/api/exporters')) return json({ exporters: [] })
    if (url.startsWith('/api/importers')) return json({ importers: [] })
    if (url.startsWith('/api/roasters')) return json({ roasters: [] })
    if (url.startsWith('/api/clients')) return json({ clients: [] })
    if (url.startsWith('/api/samples')) return json({ samples: [] })
    return json({ error: `unexpected ${url}` }, 404)
  }))
}

const continueButton = () => screen.getByRole('button', { name: /^Continue/ })
const pickType = (name: string) => fireEvent.click(screen.getAllByRole('radio', { name })[0])
const field = (name: string) => document.querySelector(`[data-field="${name}"]`) as HTMLElement

describe('SampleIntakeForm, a type sample', () => {
  beforeEach(() => stubNetwork())
  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('is created with nothing filled in', async () => {
    render(<SampleIntakeForm />)
    pickType('Type sample')
    // No contract to find: Continue is open straight away.
    expect(continueButton()).toBeEnabled()
    fireEvent.click(continueButton())

    await waitFor(() => expect(screen.getByText('Everything needed is filled in')).toBeInTheDocument(), { timeout: 4000 })
    fireEvent.click(continueButton())
    fireEvent.click(screen.getByRole('button', { name: 'Create sample' }))

    expect(await screen.findByText('TS-0042/26')).toBeInTheDocument()
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ sample_type: 'type', laboratory_id: 'lab-1', origin: 'Brazil' })
    for (const key of ['seller_id', 'exporter_id', 'client_id', 'contract_id', 'bag_type', 'bag_count', 'bags_quantity_mt', 'shipment_month']) {
      expect(posted[0][key]).toBeUndefined()
    }
  })

  it('marks no trade or quantity field as required, and a PSS still does', async () => {
    render(<SampleIntakeForm />)
    pickType('Type sample')
    fireEvent.click(continueButton())
    for (const name of ['seller', 'container_count', 'bag_type']) expect(field(name).textContent).not.toContain('*')

    pickType('PSS')
    for (const name of ['seller', 'container_count', 'bag_type']) expect(field(name).textContent).toContain('*')
    expect(screen.getByTestId('step-issues')).toHaveTextContent('Seller')
  })

  it('a PSS still needs its contract, or No contract, to leave Step 1', () => {
    render(<SampleIntakeForm />)
    pickType('PSS (pre-shipment)')
    expect(continueButton()).toBeDisabled()
  })
})
