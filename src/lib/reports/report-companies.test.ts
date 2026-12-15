import { describe, it, expect } from 'vitest'
import { toReportCompanyOptions } from './report-companies'

const base = {
  company_id: 'x', display_name: 'X', is_qc_client: false,
  has_client_role: false, has_importer_role: false, has_roaster_role: false,
  certs_3m: 0, certs_6m: 0, certs_12m: 0,
}

describe('toReportCompanyOptions', () => {
  it('maps roles to chips in fixed order and counts to numbers', () => {
    const [o] = toReportCompanyOptions([{ ...base, company_id: 'b', display_name: 'Blaser', is_qc_client: true,
      has_client_role: true, has_importer_role: true, has_roaster_role: false, certs_3m: 148, certs_6m: 367, certs_12m: 374 }])
    expect(o).toEqual({ id: 'b', label: 'Blaser', roles: ['QC client', 'Importer'], certs3m: 148, certs6m: 367, certs12m: 374 })
  })
  it('a QC client with no client-role certificate still shows the QC client chip', () => {
    const [o] = toReportCompanyOptions([{ ...base, is_qc_client: true, has_client_role: false }])
    expect(o.roles).toContain('QC client')
  })
  it('keeps the server order', () => {
    const out = toReportCompanyOptions([{ ...base, company_id: 'b' }, { ...base, company_id: 'a' }])
    expect(out.map(o => o.id)).toEqual(['b', 'a'])
  })
})
