/**
 * Company picker data for the Reports page: maps rows of the SQL function
 * report_company_options() to the options the picker renders.
 */

export type CompanyRoleChip = 'QC client' | 'Importer' | 'Roaster'

export interface ReportCompanyOptionRow {
  company_id: string
  display_name: string
  is_qc_client: boolean
  has_client_role: boolean
  has_importer_role: boolean
  has_roaster_role: boolean
  certs_3m: number
  certs_6m: number
  certs_12m: number
}

export interface ReportCompanyOption {
  id: string
  label: string
  roles: CompanyRoleChip[]
  certs3m: number
  certs6m: number
  certs12m: number
}

export function toReportCompanyOptions(rows: ReportCompanyOptionRow[]): ReportCompanyOption[] {
  return rows.map((r) => {
    const roles: CompanyRoleChip[] = []
    if (r.is_qc_client || r.has_client_role) roles.push('QC client')
    if (r.has_importer_role) roles.push('Importer')
    if (r.has_roaster_role) roles.push('Roaster')
    return {
      id: r.company_id,
      label: r.display_name,
      roles,
      certs3m: Number(r.certs_3m) || 0,
      certs6m: Number(r.certs_6m) || 0,
      certs12m: Number(r.certs_12m) || 0,
    }
  })
}
