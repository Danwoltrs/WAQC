// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { QcConfigPanel, type QcConfigData } from './qc-config-panel'
import { DEFAULT_CERTIFICATE_PATTERN } from '@/types/certificate-pattern'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const data = (over: Partial<QcConfigData> = {}): QcConfigData => ({
  certificatePattern: DEFAULT_CERTIFICATE_PATTERN,
  certificateValidityEnabled: false,
  certificateValidityMonths: 6,
  pricingModel: 'per_pound',
  currency: 'USD',
  billingBasis: 'approved_only',
  paymentTerms: '',
  feePayer: 'client_pays',
  billingNotes: '',
  qcFeeCoBrokerCompanyId: null,
  toleranceAutoApprove: false,
  certificatesToAllParties: false,
  finalWord: 'wolthers',
  finalWordFixed: false,
  buyerSampleAddressId: null,
  stuffingRequest: 'off',
  trackSs: false,
  logoUrl: null,
  ...over,
})

describe('QcConfigPanel Samples setting', () => {
  it('offers PSS only / PSS and SS and saves trackSs true when PSS and SS is chosen', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    const onSave = vi.fn()
    render(<QcConfigPanel open onOpenChange={() => {}} data={data()} onSave={onSave} />)
    const group = screen.getByLabelText('Samples', { selector: '[role]' })
    expect(group).toBeTruthy()
    expect(screen.getByText('PSS only')).toBeTruthy()
    expect(screen.getByText('PSS and SS: approved contracts appear on the SS tracker.')).toBeTruthy()
    await userEvent.click(screen.getByText('PSS and SS'))
    await userEvent.click(screen.getByRole('button', { name: /^save/i }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({ trackSs: true })
  })
})
