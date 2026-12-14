import { describe, it, expect, vi, beforeAll } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { CompanyReportPicker } from './company-report-picker'
import type { ReportCompanyOption } from '@/lib/reports/report-companies'

const OPTIONS: ReportCompanyOption[] = [
  { id: 'ofi-id', label: 'OFI', roles: ['Importer'], certs3m: 90, certs6m: 150, certs12m: 277 },
  { id: 'mp-id', label: 'Mother Parkers', roles: ['Roaster'], certs3m: 1, certs6m: 2, certs12m: 3 },
  { id: 'ahold-id', label: 'Ahold', roles: ['QC client'], certs3m: 4, certs6m: 5, certs12m: 6 },
]

beforeAll(() => {
  // cmdk and Radix popovers need these in jsdom.
  ;(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  Element.prototype.scrollIntoView ??= () => {}
})

function open(onValueChange = vi.fn()) {
  render(<CompanyReportPicker options={OPTIONS} value="" onValueChange={onValueChange} />)
  fireEvent.click(screen.getByRole('combobox'))
  return onValueChange
}

describe('CompanyReportPicker', () => {
  it('shows the placeholder', () => {
    render(<CompanyReportPicker options={OPTIONS} value="" onValueChange={() => {}} />)
    expect(screen.getByText('Select a company')).toBeTruthy()
  })

  it('typing "moth" leaves only Mother Parkers', () => {
    open()
    fireEvent.change(screen.getByPlaceholderText('Search companies…'), { target: { value: 'moth' } })
    expect(screen.getByText('Mother Parkers')).toBeTruthy()
    expect(screen.queryByText('OFI')).toBeNull()
    expect(screen.queryByText('Ahold')).toBeNull()
  })

  it('a row shows the role chip and the 12-month count', () => {
    open()
    expect(screen.getByText('Importer')).toBeTruthy()
    expect(screen.getByText('277 · 12 mo')).toBeTruthy()
    expect(screen.getByText('90 · 3 mo')).toBeTruthy()
  })

  it('selecting a row calls onValueChange with the id', () => {
    const onValueChange = open()
    fireEvent.click(screen.getByText('OFI'))
    expect(onValueChange).toHaveBeenCalledWith('ofi-id')
  })

  it('shows the empty message', () => {
    open()
    fireEvent.change(screen.getByPlaceholderText('Search companies…'), { target: { value: 'zzzz' } })
    expect(screen.getByText('No companies found')).toBeTruthy()
  })
})
