import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

/**
 * An SS linked to a PSS that covers several contracts (Anderson, 2026-12-07).
 *
 * Bug: picking the PSS's LAB UNIT (contract #1) added the other contracts to
 * the SS as sub-contract rows, so one shipment sample stood for every
 * container; picking any other contract added nothing. Which row the search
 * offered first decided it, so it looked random. A shipment sample is drawn
 * per shipment: the SS now files on its one contract, and the others are
 * offered as SS of their own once it is created.
 */

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'u-anderson', email: 'anderson@wolthers.com' },
    profile: { id: 'u-anderson', email: 'anderson@wolthers.com', qc_role: 'lab_personnel', laboratory_id: 'lab-1', is_global_admin: false },
  }),
}))

// Live SS rows already on file, by column (the follow-up check); every
// submit-time name lookup finds nothing.
const registered = vi.hoisted(() => ({ linked_pss_sample_id: [] as string[], contract_id: [] as string[] }))
vi.mock('@/lib/supabase', () => {
  const builder = (): any => {
    const b: any = new Proxy({}, {
      get: (_t, prop) => {
        // Any other query, awaited, finds nothing.
        if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: [], error: null })
        if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: null, error: null })
        if (prop === 'in') {
          return async (col: keyof typeof registered) => ({ data: (registered[col] ?? []).map((id) => ({ [col]: id })), error: null })
        }
        return () => b
      },
    })
    return b
  }
  return { supabase: { from: () => builder() } }
})

import { SampleIntakeForm } from './sample-intake-form'

const sibling = (id: string, seller: string, importerRef: string, cert: string) => ({
  id, tracking_number: `SAN-${id}/26`, contract_ordinal: 2, importer_name: 'Bernhard Rothfos GmbH', roaster_name: null,
  end_client_name: null, qc_client_name: 'Dunkin', client_id: 'co-dunkin', importer_is_qc_client: false,
  buyer_contract_nr: importerRef, seller_contract_nr: seller, wolthers_contract_nr: null, contract_id: null,
  roaster_contract_nr: null, end_client_contract_nr: null, qc_client_contract_nr: null, supplier_contract_nr: null,
  ico_number: null, container_nr: null, exporter_sample_number: '197/26', bag_count: 333, bag_weight_kg: 60, bag_type: 'jute_bag',
  bags_quantity_mt: 19.98, equivalent_60kg_bags: 333, container_count: 1, bags_per_box: 333, container_size: '20ft',
  shipment_month: null, has_certificate: true, certificate_id: `cert-${id}`, certificate_number: cert, status: 'approved',
  workflow_stage: 'certified', deleted_at: null,
})
// The lot of the screenshot: one PSS, three contracts, S0144 is the lab unit.
const pss = {
  id: 'pss-1', tracking_number: 'SAN-00001/26', sample_type: 'pss', status: 'approved', lab_source_sample_id: null, contract_ordinal: 1,
  certificate_id: 'cert-1', certificate_number: 'BR-037675/26',
  seller_name: 'Nucoffee', seller_legal_name: 'Nucoffee', exporter_name: 'Nucoffee', exporter_legal_name: 'Nucoffee',
  same_seller_shipper: true, importer_name: 'Rothfos GmbH', importer_is_qc_client: false, client_id: 'co-dunkin', qc_client_name: 'Dunkin',
  roaster_name: null, end_client_name: null, seller_contract_nr: '2026-S0144', buyer_contract_nr: 'P101420-1', wolthers_contract_nr: null,
  contract_id: null, origin: 'Brazil', micro_origin: 'Cerrado Mineiro', quality_spec_id: 'spec-1', quality_name: 'Dunkin',
  crop_year: null, bag_type: 'jute_bag', bag_weight_kg: 60, bag_count: 333, bags_quantity_mt: 19.98, equivalent_60kg_bags: 333,
  container_count: 1, bags_per_box: 333, container_size: '20ft', certifications: [], shipment_month: null, exporter_sample_number: '197/26',
  sub_contracts: [
    sibling('pss-2', '2026-S0145', 'P101421-1', 'BR-037676/26'),
    sibling('pss-3', '2026-S0146', 'P101422-1', 'BR-037677/26'),
  ],
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let posted: Array<Record<string, any>>

function stubNetwork() {
  posted = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('/api/samples') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      posted.push(body)
      return json({
        sample: { id: `ss-${posted.length}`, tracking_number: `SAN-0099${posted.length}/26`, sample_type: 'ss', exporter_sample_number: '197/26' },
        siblings: { created: [], failed: [] },
      }, 201)
    }
    if (url.startsWith('/api/samples?sample_type=pss')) return json({ samples: [pss] })
    if (url.startsWith('/api/contracts/search')) return json({ contracts: [] })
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

const stepTitle = () => document.querySelector('[aria-current="step"]')?.textContent ?? ''
const search = () => screen.getByRole('combobox', { name: /PSS or contract/ })

async function linkPss(query: string, optionLabel: string) {
  await waitFor(() => expect(search()).toBeInTheDocument(), { timeout: 4000 })
  fireEvent.change(search(), { target: { value: query } })
  fireEvent.click(await screen.findByText(optionLabel, {}, { timeout: 4000 }))
}

async function finishFromDetails(expectedPosts: number) {
  expect(stepTitle()).toContain('Sample and quantity')
  await waitFor(() => expect(screen.queryByTestId('step-issues')).not.toBeInTheDocument(), { timeout: 4000 })
  fireEvent.click(screen.getByRole('button', { name: /^Continue/ }))
  expect(stepTitle()).toContain('Review and finish')
  fireEvent.click(screen.getByRole('button', { name: /^Create sample/ }))
  await waitFor(() => expect(posted).toHaveLength(expectedPosts), { timeout: 4000 })
  return posted[expectedPosts - 1]
}

describe('SampleIntakeForm — an SS on a PSS that covers several contracts', () => {
  beforeEach(() => {
    stubNetwork()
    registered.linked_pss_sample_id = []
    registered.contract_id = []
    localStorage.setItem('sample-intake-form', JSON.stringify({ sample_type: 'ss', laboratory_id: 'lab-1' }))
  })
  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('files the SS on contract #1 alone, then offers an SS for each other contract', async () => {
    const onSuccess = vi.fn()
    render(<SampleIntakeForm onSuccess={onSuccess} asDialog />)
    await linkPss('BR-037675', 'BR-037675/26 · Nucoffee · Brazil')

    // No sub-contract rows: the review names the other contracts instead.
    fireEvent.click(screen.getByRole('button', { name: /^Continue/ }))
    await waitFor(() => expect(screen.getByTestId('ss-follow-ups-notice')).toHaveTextContent('2 other contracts'), { timeout: 4000 })
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))

    const first = await finishFromDetails(1)
    expect(first).toMatchObject({ sample_type: 'ss', linked_pss_sample_id: 'pss-1', seller_contract_nr: '2026-S0144' })
    expect(first.contracts ?? []).toEqual([])

    // The window stays open and offers the other two.
    const list = await screen.findByTestId('ss-follow-ups', {}, { timeout: 4000 })
    expect(within(list).getByText('2026-S0145 · Bernhard Rothfos GmbH P101421-1')).toBeInTheDocument()
    expect(within(list).getByText('2026-S0146 · Bernhard Rothfos GmbH P101422-1')).toBeInTheDocument()
    expect(screen.queryByText(/SAN-/)).not.toBeInTheDocument()
    expect(onSuccess).not.toHaveBeenCalled()

    // Register the next: a fresh SS linked to that contract's PSS, on Step 2.
    registered.linked_pss_sample_id = ['pss-1']
    fireEvent.click(screen.getByRole('button', { name: /Register the shipment sample for 2026-S0145/ }))
    await waitFor(() => expect(screen.getByDisplayValue('P101421-1')).toBeInTheDocument(), { timeout: 4000 })
    const second = await finishFromDetails(2)
    expect(second).toMatchObject({ sample_type: 'ss', linked_pss_sample_id: 'pss-2', buyer_contract_nr: 'P101421-1', laboratory_id: 'lab-1' })
    expect(second.contracts ?? []).toEqual([])

    // Contract #1 has its SS now: only S0146 is left. Done ends it.
    const left = await screen.findByTestId('ss-follow-ups', {}, { timeout: 4000 })
    expect(within(left).getAllByRole('listitem')).toHaveLength(1)
    expect(within(left).getByText(/2026-S0146/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it('offers the same contracts whichever one is picked first', async () => {
    render(<SampleIntakeForm onSuccess={vi.fn()} asDialog />)
    await linkPss('BR-037676', 'BR-037676/26 · Bernhard Rothfos GmbH · Brazil')
    const body = await finishFromDetails(1)
    expect(body).toMatchObject({ linked_pss_sample_id: 'pss-2' })
    const list = await screen.findByTestId('ss-follow-ups', {}, { timeout: 4000 })
    expect(within(list).getByText('2026-S0144 · Rothfos GmbH P101420-1')).toBeInTheDocument()
    expect(within(list).getByText(/2026-S0146/)).toBeInTheDocument()
  })

  it('leaves out contracts that already have a shipment sample, and closes as before when none are left', async () => {
    registered.linked_pss_sample_id = ['pss-2', 'pss-3']
    const onSuccess = vi.fn()
    render(<SampleIntakeForm onSuccess={onSuccess} asDialog />)
    await linkPss('BR-037675', 'BR-037675/26 · Nucoffee · Brazil')
    await finishFromDetails(1)
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(screen.queryByTestId('ss-follow-ups')).not.toBeInTheDocument()
  })
})
