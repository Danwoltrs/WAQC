/**
 * The Reports page company list, built in the app.
 *
 * The picker reads it from the SQL function report_company_options()
 * (database/migrations/20261213000000_report_company_options.sql), which is
 * applied to the live database by hand. Until it is there, the rpc fails and
 * the page would list nobody, so no report could be printed for anyone. This
 * builds the same rows from the same tables, through the caller's row-level
 * security (the function is SECURITY INVOKER too), so the result and who may
 * see it are the same.
 *
 * Rules, as in the SQL:
 * - a company is listed when it is the client, importer or roaster on at least
 *   one certificate of a live (not soft-deleted) sample;
 * - a roaster role counts only when the roaster is also that sample's client or
 *   importer, or the client shares certificates with all parties for that lab;
 * - counts are distinct certificates in the last 3 / 6 / 12 calendar months;
 * - our own record, W&A QC, is left out;
 * - busiest over 12 months first, then by name.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { selectAllPages } from '@/lib/supabase-paged'
import { selectInChunks } from '@/lib/supabase-in-chunks'
import { fetchShareWithAllClients, shareKey } from '@/lib/approval-notification/send-queue'
import type { ReportCompanyOptionRow } from './report-companies'

/** Our own company record; nobody prints a report about it. */
const OWN_RECORD = 'W&A QC'

export interface CertRoleRow {
  id: string
  created_at: string
  sample: {
    deleted_at: string | null
    client_id: string | null
    importer_id: string | null
    roaster_id: string | null
    laboratory_id: string | null
  } | null
}

export interface CompanyNameRow {
  id: string
  name: string | null
  fantasy_name: string | null
  is_qc_client: boolean | null
}

type Role = 'client' | 'importer' | 'roaster'

/** `now - interval 'n months'` as Postgres reads it: same day, clamped to the month's last day. */
export function monthsBack(now: Date, n: number): number {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth() - n
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return Date.UTC(
    y, m, Math.min(now.getUTCDate(), lastDay),
    now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds(), now.getUTCMilliseconds(),
  )
}

const isLive = (c: CertRoleRow): c is CertRoleRow & { sample: NonNullable<CertRoleRow['sample']> } =>
  !!c.sample && !c.sample.deleted_at

/** A roaster that is neither the client nor the importer, so the client's sharing setting decides. */
function roasterNeedsSharing(s: NonNullable<CertRoleRow['sample']>): boolean {
  return !!s.roaster_id && s.roaster_id !== s.client_id && s.roaster_id !== s.importer_id
}

/** (client, lab) pairs whose sharing flag decides a roaster-only certificate. */
export function roasterSharePairs(certs: CertRoleRow[]): Array<{ company_id: string; laboratory_id: string }> {
  const seen = new Map<string, { company_id: string; laboratory_id: string }>()
  for (const c of certs) {
    if (!isLive(c) || !roasterNeedsSharing(c.sample)) continue
    const { client_id, laboratory_id } = c.sample
    if (!client_id || !laboratory_id) continue
    seen.set(shareKey(client_id, laboratory_id), { company_id: client_id, laboratory_id })
  }
  return [...seen.values()]
}

/** Each company's roles on one certificate, with the sharing rule applied to the roaster. */
function rolesOf(c: CertRoleRow, shared: Set<string>): Array<[string, Role]> {
  if (!isLive(c)) return []
  const s = c.sample
  const out: Array<[string, Role]> = []
  if (s.client_id) out.push([s.client_id, 'client'])
  if (s.importer_id) out.push([s.importer_id, 'importer'])
  if (s.roaster_id) {
    const visible = !roasterNeedsSharing(s)
      || (!!s.client_id && !!s.laboratory_id && shared.has(shareKey(s.client_id, s.laboratory_id)))
    if (visible) out.push([s.roaster_id, 'roaster'])
  }
  return out
}

/** Every company id that plays any role on a live certificate (roasters before the sharing rule). */
export function companyIdsOf(certs: CertRoleRow[]): string[] {
  const ids = new Set<string>()
  for (const c of certs) {
    if (!isLive(c)) continue
    for (const id of [c.sample.client_id, c.sample.importer_id, c.sample.roaster_id]) if (id) ids.add(id)
  }
  return [...ids]
}

export function buildReportCompanyRows(
  certs: CertRoleRow[],
  shared: Set<string>,
  companies: CompanyNameRow[],
  now: Date = new Date(),
): ReportCompanyOptionRow[] {
  const cut3 = monthsBack(now, 3)
  const cut6 = monthsBack(now, 6)
  const cut12 = monthsBack(now, 12)

  const byCompany = new Map<string, { roles: Set<Role>; certs: Map<string, number> }>()
  for (const c of certs) {
    for (const [companyId, role] of rolesOf(c, shared)) {
      let entry = byCompany.get(companyId)
      if (!entry) byCompany.set(companyId, (entry = { roles: new Set(), certs: new Map() }))
      entry.roles.add(role)
      entry.certs.set(c.id, new Date(c.created_at).getTime())
    }
  }

  const companyById = new Map(companies.map((co) => [co.id, co]))
  const rows: ReportCompanyOptionRow[] = []
  for (const [companyId, entry] of byCompany) {
    const co = companyById.get(companyId)
    if (!co) continue
    const display = co.fantasy_name?.trim() || co.name
    if (!display || display === OWN_RECORD) continue
    const times = [...entry.certs.values()]
    rows.push({
      company_id: companyId,
      display_name: display,
      is_qc_client: !!co.is_qc_client,
      has_client_role: entry.roles.has('client'),
      has_importer_role: entry.roles.has('importer'),
      has_roaster_role: entry.roles.has('roaster'),
      certs_3m: times.filter((t) => t >= cut3).length,
      certs_6m: times.filter((t) => t >= cut6).length,
      certs_12m: times.filter((t) => t >= cut12).length,
    })
  }
  return rows.sort((a, b) => b.certs_12m - a.certs_12m || a.display_name.localeCompare(b.display_name))
}

/** Read certificates, sharing settings and company names, then build the picker rows. Throws on a failed read. */
export async function fetchReportCompanyRows(
  db: SupabaseClient<any>,
  now: Date = new Date(),
): Promise<ReportCompanyOptionRow[]> {
  // Paged: every certificate ever passes PostgREST's 1000-row cap.
  const { data: certs, error } = await selectAllPages<CertRoleRow>((from, to) =>
    db
      .from('certificates')
      .select('id, created_at, sample:samples!certificates_sample_id_fkey(deleted_at, client_id, importer_id, roaster_id, laboratory_id)')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to) as unknown as PromiseLike<{ data: CertRoleRow[] | null; error: any }>,
  )
  if (error) throw error
  const live = (certs ?? []).filter(isLive)

  const shared = await fetchShareWithAllClients(db, roasterSharePairs(live))

  const { data: companies, error: companiesError } = await selectInChunks<CompanyNameRow>(
    companyIdsOf(live),
    async (chunk) => await db.from('companies').select('id, name, fantasy_name, is_qc_client').in('id', chunk),
  )
  if (companiesError) throw companiesError

  return buildReportCompanyRows(live, shared, companies ?? [], now)
}
