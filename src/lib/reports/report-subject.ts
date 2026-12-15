import type { SupabaseClient } from '@supabase/supabase-js'
import {
  isRoasterCompany,
  maskShipper,
  resolveClientSankeyType,
  type ClientSankeyType,
  type RawCertSampleRow,
  type WeeklySSCertRow,
} from '@/lib/report-data'
import { fetchShareWithAllClients, shareKey } from '@/lib/approval-notification/send-queue'

/** Columns read for the company a report is about. */
export const SUBJECT_COMPANY_SELECT =
  'id, name, fantasy_name, logo_url, company_types, trading_roles, is_qc_client'

/** Appended to the fetchers' sample select so roles can be matched. */
export const SUBJECT_SAMPLE_FIELDS =
  'importer_id, roaster_id, laboratory_id, client:companies!samples_client_id_fkey(name,fantasy_name,company_types)'

export type SubjectRole = 'client' | 'importer' | 'roaster'

export interface SubjectCompanyRow {
  id: string
  name: string | null
  fantasy_name: string | null
  logo_url: string | null
  company_types: string[] | null
  trading_roles: string[] | null
  is_qc_client: boolean | null
}

export interface ReportSubject {
  id: string
  display: string
  logo_url: string | null
  role: SubjectRole
  /** True for a company that is not a QC client: it sees only certificates it is a party to. */
  isParty: boolean
  isRoaster: boolean
  sankeyType: ClientSankeyType
}

/** The roles the subject plays on one certificate's sample. */
export function rolesOn(c: RawCertSampleRow, subjectId: string): Set<SubjectRole> {
  const roles = new Set<SubjectRole>()
  const s = c.sample
  if (!s) return roles
  if (s.client_id === subjectId) roles.add('client')
  if (s.importer_id === subjectId) roles.add('importer')
  if (s.roaster_id === subjectId) roles.add('roaster')
  return roles
}

/**
 * Mark a mapped row with whether the subject is the certificate's client, and
 * mask the shipper when it is not (only the client sees the shipper). Call per
 * certificate, before any aggregation, rating or Sankey reads exporter_name.
 */
export function toSubjectRow<T extends WeeklySSCertRow>(row: T, c: RawCertSampleRow, subjectId: string): T {
  const asClient = rolesOn(c, subjectId).has('client')
  row.as_client = asClient
  return asClient ? row : maskShipper(row)
}

/** Rows of certificates the subject is the client of; only these name a shipper. */
export const isOwnShipperRow = (r: { as_client?: boolean }): boolean => r.as_client !== false
export function ownShipperRows<T extends { as_client?: boolean }>(rows: T[]): T[] {
  return rows.filter(isOwnShipperRow)
}

function isRoasterOnly(c: RawCertSampleRow, subjectId: string): boolean {
  const roles = rolesOn(c, subjectId)
  return roles.size === 1 && roles.has('roaster')
}

/** (client, lab) pairs whose sharing flag decides roaster-only certificates. */
export function sharedPairsNeeded(
  certs: RawCertSampleRow[],
  subjectId: string,
): Array<{ company_id: string; laboratory_id: string }> {
  const seen = new Map<string, { company_id: string; laboratory_id: string }>()
  for (const c of certs) {
    const s = c.sample
    if (!s || !s.client_id || !s.laboratory_id) continue
    if (!isRoasterOnly(c, subjectId)) continue
    seen.set(shareKey(s.client_id, s.laboratory_id), {
      company_id: s.client_id,
      laboratory_id: s.laboratory_id,
    })
  }
  return [...seen.values()]
}

/** Client and importer always see it; a roaster alone only when the client shares with all parties. */
export function visibleToSubject(c: RawCertSampleRow, subjectId: string, shared: Set<string>): boolean {
  const roles = rolesOn(c, subjectId)
  if (roles.has('client') || roles.has('importer')) return true
  if (!roles.has('roaster')) return false
  const s = c.sample
  if (!s?.client_id || !s.laboratory_id) return false
  return shared.has(shareKey(s.client_id, s.laboratory_id))
}

export function resolveSubject(company: SubjectCompanyRow, certs: RawCertSampleRow[]): ReportSubject {
  const display = company.fantasy_name?.trim() || company.name || ''
  const base = { id: company.id, display, logo_url: company.logo_url }
  if (company.is_qc_client) {
    return {
      ...base,
      role: 'client',
      isParty: false,
      isRoaster: isRoasterCompany(company.company_types),
      sankeyType: resolveClientSankeyType(company.company_types, company.trading_roles),
    }
  }
  let asClient = 0
  let asRoaster = 0
  let asImporter = 0
  for (const c of certs) {
    const roles = rolesOn(c, company.id)
    if (roles.has('client')) asClient++
    if (roles.has('roaster')) asRoaster++
    if (roles.has('importer')) asImporter++
  }
  // A company that is not a QC client but is mostly the client on its certificates reads as a client report.
  if (asClient > asImporter && asClient > asRoaster) {
    return {
      ...base,
      role: 'client',
      isParty: false,
      isRoaster: isRoasterCompany(company.company_types),
      sankeyType: resolveClientSankeyType(company.company_types, company.trading_roles),
    }
  }
  const role: SubjectRole = asRoaster > asImporter ? 'roaster' : 'importer'
  return {
    ...base,
    role,
    isParty: true,
    isRoaster: role === 'roaster',
    sankeyType: role === 'roaster' ? 'party_roaster' : 'party_importer',
  }
}

/** Keep only the certificates the company may see, and resolve its report type from them. */
export async function narrowToSubject(
  db: SupabaseClient<any>,
  company: SubjectCompanyRow,
  certs: RawCertSampleRow[],
): Promise<{ subject: ReportSubject; certs: RawCertSampleRow[] }> {
  const live = certs.filter((c) => c.sample && !c.sample.deleted_at && rolesOn(c, company.id).size > 0)
  const shared = await fetchShareWithAllClients(db, sharedPairsNeeded(live, company.id))
  const visible = live.filter((c) => visibleToSubject(c, company.id, shared))
  return { subject: resolveSubject(company, visible), certs: visible }
}
