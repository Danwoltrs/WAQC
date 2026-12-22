/**
 * Reads behind the main page's lots. Every read pages past the 1,000 rows one
 * PostgREST answer holds, and every failed read throws: a number that could
 * not be read must never be shown as zero.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { companyDisplayName } from '@/lib/contract-intake-mapping'
import { rejectionViolations } from '@/lib/reports/rejection-reasons'
import { chunkIds } from '@/lib/supabase-in-chunks'
import { selectAllPages } from '@/lib/supabase-paged'
import { buildDecidedLots, lotLabel, type DecidedLot, type LotCertificate, type LotMember } from './lots'

/** Never `tracking_number`: the internal number has no business on this page. */
export const LOT_COLUMNS = `
  id, lab_source_sample_id, laboratory_id, created_at, sample_type, status, workflow_stage, client_id, quality_name,
  equivalent_60kg_bags, wolthers_contract_nr, buyer_contract_nr, container_nr, ico_number, exporter_sample_number, offer_number,
  quality_spec:client_qualities(custom_name),
  client:companies!samples_client_id_fkey(name, fantasy_name),
  seller:companies!samples_seller_id_fkey(name, fantasy_name),
  exporter:companies!samples_exporter_id_fkey(name, fantasy_name)
`

type PageQuery = (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>

/** Every row of a query, or a throw. `page` must order by a unique column. */
export async function readAll(page: PageQuery): Promise<any[]> {
  const { data, error } = await selectAllPages<any>(page)
  if (error) throw error
  return data ?? []
}

/** `readAll` for a long id list: 200 ids a request, a few requests at a time. */
export async function readByIds(ids: string[], page: (chunk: string[], from: number, to: number) => ReturnType<PageQuery>): Promise<any[]> {
  const chunks = chunkIds([...new Set(ids)])
  const rows: any[] = []
  for (let i = 0; i < chunks.length; i += 6) {
    const got = await Promise.all(chunks.slice(i, i + 6).map((chunk) => readAll((from, to) => page(chunk, from, to))))
    for (const r of got) rows.push(...r)
  }
  return rows
}

/** The names a lot row shows. The seller falls back to the shipper, the quality to its spec. */
export function lotNames(s: any): { client: string | null; seller: string | null; quality: string | null } {
  return {
    client: companyDisplayName(s.client) || null,
    seller: companyDisplayName(s.seller) || companyDisplayName(s.exporter) || null,
    quality: s.quality_name?.trim() || s.quality_spec?.custom_name?.trim() || null,
  }
}

function toMember(s: any): LotMember {
  const names = lotNames(s)
  const bags = Number(s.equivalent_60kg_bags)
  return {
    id: s.id,
    labSourceId: s.lab_source_sample_id ?? null,
    laboratoryId: s.laboratory_id ?? null,
    createdAt: s.created_at,
    sampleType: s.sample_type ?? null,
    clientId: s.client_id ?? null,
    clientName: names.client,
    sellerName: names.seller,
    quality: names.quality,
    bags60: s.equivalent_60kg_bags != null && Number.isFinite(bags) ? bags : null,
    label: lotLabel(s),
    wolthersNr: s.wolthers_contract_nr ?? null,
  }
}

/** Issued, or a pre-certificate on standby (stored as a draft): both mean the lab has decided. */
const decides = (c: any): boolean => c.status === 'issued' || (c.status === 'draft' && !!c.standby_at)

/**
 * The lots first decided inside [start, end), of one laboratory or, with
 * `labId` null, of all of them (only the All labs route does that).
 *
 * All certificates of each lot are read, older ones too: a contract added
 * later gets its own certificate, and must not decide the lot again.
 */
export async function loadDecidedLots(
  db: SupabaseClient,
  range: { labId: string | null; start: string; end: string },
): Promise<DecidedLot[]> {
  const inLab = (q: any, column: string) => (range.labId === null ? q : q.eq(column, range.labId))

  const inRange = (await readAll((from, to) =>
    inLab(
      (db as any)
        .from('certificates')
        .select('id, status, standby_at, sample:samples!certificates_sample_id_fkey!inner(id, lab_source_sample_id, laboratory_id, deleted_at)')
        .is('voided_at', null)
        .in('status', ['issued', 'draft'])
        .is('sample.deleted_at', null)
        .gte('created_at', range.start)
        .lt('created_at', range.end),
      'sample.laboratory_id',
    ).order('id').range(from, to),
  )).filter(decides)
  const lotIds = [...new Set(inRange.map((c) => (c.sample.lab_source_sample_id ?? c.sample.id) as string))]
  if (lotIds.length === 0) return []

  const rowsBy = (column: string) =>
    readByIds(lotIds, (chunk, from, to) =>
      inLab((db as any).from('samples').select(LOT_COLUMNS).in(column, chunk).is('deleted_at', null), 'laboratory_id')
        .order('id').range(from, to))
  const members = (await Promise.all([rowsBy('id'), rowsBy('lab_source_sample_id')])).flat().map(toMember)

  const certificates: LotCertificate[] = (await readByIds(members.map((m) => m.id), (chunk, from, to) =>
    (db as any)
      .from('certificates')
      .select('id, sample_id, certificate_number, created_at, status, standby_at, is_rejected, compliance_violations, override_comment')
      .in('sample_id', chunk)
      .is('voided_at', null)
      .in('status', ['issued', 'draft'])
      .order('id').range(from, to),
  )).filter(decides).map((c) => ({
    sampleId: c.sample_id,
    number: c.certificate_number,
    createdAt: c.created_at,
    isRejected: !!c.is_rejected,
    violations: rejectionViolations(!!c.is_rejected, c.compliance_violations, c.override_comment),
  }))

  const start = Date.parse(range.start)
  const end = Date.parse(range.end)
  return buildDecidedLots(members, certificates).filter((l) => {
    const t = Date.parse(l.decidedAt)
    return t >= start && t < end
  })
}

/** Every live, undecided lab unit; of one laboratory, or of all with `labId` null. */
export async function loadUndecidedSamples(db: SupabaseClient, labId: string | null, columns: string): Promise<any[]> {
  return readAll((from, to) => {
    const q = (db as any)
      .from('samples')
      .select(columns)
      .is('lab_source_sample_id', null)
      .is('deleted_at', null)
      .or('workflow_stage.is.null,workflow_stage.not.in.(certified,rejected)')
    return (labId === null ? q : q.eq('laboratory_id', labId)).order('id').range(from, to)
  })
}
