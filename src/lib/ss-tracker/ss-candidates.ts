// src/lib/ss-tracker/ss-candidates.ts
// The SS samples the drawer's "Match an SS" offers for one row: live SS of the row's client that no
// PSS claims yet, in the lab view, newest first, each named by what a person would quote. Read with the
// service role behind the staff check of GET /api/ss-tracker/ss-candidates.
// No select names samples.tracking_number, and no label is ever an internal SAN- number.
import type { SupabaseClient } from '@supabase/supabase-js'
import { isLabNumber } from '@/lib/sample-reference'
import { formatDayMonth, toBrazilDate } from './dates'

export interface SsCandidate { id: string; label: string; receivedOn: string }

export const MAX_SS_CANDIDATES = 50

const SS_COLS = 'id, container_nr, exporter_sample_number, created_at'
const CERT_COLS = 'sample_id, certificate_number, issued_at'

interface RawSs { id: string; container_nr: string | null; exporter_sample_number: string | null; created_at: string | null }
interface RawCert { sample_id: string | null; certificate_number: string | null; issued_at: string | null }

// PostgREST builders, untyped: the generated types do not know every column read here.
type Query = any

/** A value a person may be shown: trimmed, not empty, never an internal SAN- number. */
function shown(value: string | null | undefined): string | null {
  const s = value?.trim()
  return s && !isLabNumber(s) ? s : null
}

const time = (v: string | null): number => (v ? Date.parse(v) || 0 : 0)

/** Sample id → the number of its latest issued certificate. */
export function latestCertificateNumbers(rows: RawCert[]): Map<string, string> {
  const latest = new Map<string, RawCert>()
  for (const r of rows) {
    if (!r.sample_id || !shown(r.certificate_number)) continue
    const prev = latest.get(r.sample_id)
    if (!prev || time(r.issued_at) > time(prev.issued_at)) latest.set(r.sample_id, r)
  }
  return new Map([...latest].map(([id, r]) => [id, shown(r.certificate_number)!]))
}

/** The certificate number, else the container, else the exporter's sample number, else when it came in. */
export function candidateLabel(ss: RawSs, certificateNumber: string | null): string {
  return certificateNumber
    ?? shown(ss.container_nr)
    ?? shown(ss.exporter_sample_number)
    ?? `SS received ${formatDayMonth(ss.created_at) || '—'}`
}

/**
 * The SS samples a row can be matched to. `labId` is the lab view; a caller confined to their own lab
 * must have one (fail closed). A row with no client gets none: an SS of another client is refused anyway.
 */
export async function loadSsCandidates(
  db: SupabaseClient, opts: { clientId: string | null; labId: string | null; confined: boolean },
): Promise<SsCandidate[]> {
  if (opts.confined && !opts.labId) throw new Error('SS tracker: a caller confined to one laboratory needs that laboratory')
  if (!opts.clientId) return []
  const q = db as Query

  let samples = q.from('samples').select(SS_COLS)
    .eq('sample_type', 'ss').is('deleted_at', null).is('linked_pss_sample_id', null).eq('client_id', opts.clientId)
  if (opts.labId) samples = samples.eq('laboratory_id', opts.labId)
  const { data: ssRows, error } = await samples.order('created_at', { ascending: false }).limit(MAX_SS_CANDIDATES)
  if (error) throw new Error(`SS tracker: could not read the SS samples: ${error.message ?? String(error)}`)
  const list = (ssRows ?? []) as RawSs[]
  if (list.length === 0) return []

  // The current version of each certificate, not voided, not a standby draft (as the tracker reads them).
  const { data: certRows, error: certError } = await q.from('certificates').select(CERT_COLS)
    .in('sample_id', list.map(s => s.id)).eq('is_latest', true).eq('status', 'issued').is('voided_at', null)
  if (certError) throw new Error(`SS tracker: could not read the SS certificates: ${certError.message ?? String(certError)}`)
  const certs = latestCertificateNumbers((certRows ?? []) as RawCert[])

  return list.map(ss => ({
    id: ss.id,
    label: candidateLabel(ss, certs.get(ss.id) ?? null),
    receivedOn: (ss.created_at && toBrazilDate(ss.created_at)) || '',
  }))
}
