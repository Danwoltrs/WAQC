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

  it('typing "cafe" ignores hex-like ids: only Cafe Imports remains', () => {
    const options: ReportCompanyOption[] = [
      { id: 'cafe0000-1111', label: 'Mother Parkers', roles: ['Roaster'], certs3m: 1, certs6m: 2, certs12m: 3 },
      { id: 'b0b0b0b0-2222', label: 'Cafe Imports', roles: ['Importer'], certs3m: 1, certs6m: 2, certs12m: 9 },
    ]
    render(<CompanyReportPicker options={options} value="" onValueChange={() => {}} />)
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.change(screen.getByPlaceholderText('Search companies…'), { target: { value: 'cafe' } })
    expect(screen.getByText('Cafe Imports')).toBeTruthy()
    expect(screen.queryByText('Mother Parkers')).toBeNull()
  })

  it('sorts by 12-month count desc, then label', () => {
    const options: ReportCompanyOption[] = [
      { id: 'a', label: 'Zeta', roles: [], certs3m: 0, certs6m: 0, certs12m: 5 },
      { id: 'b', label: 'Beta', roles: [], certs3m: 0, certs6m: 0, certs12m: 5 },
      { id: 'c', label: 'Alpha', roles: [], certs3m: 0, certs6m: 0, certs12m: 1 },
      { id: 'd', label: 'Top', roles: [], certs3m: 0, certs6m: 0, certs12m: 50 },
    ]
    render(<CompanyReportPicker options={options} value="" onValueChange={() => {}} />)
    fireEvent.click(screen.getByRole('combobox'))
    const names = screen.getAllByRole('option').map((o) => o.textContent?.slice(0, 3))
    expect(names).toEqual(['Top', 'Bet', 'Zet', 'Alp'])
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
