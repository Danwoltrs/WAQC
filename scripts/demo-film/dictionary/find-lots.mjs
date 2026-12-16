// Lists lots the film could be shot from. It only reads.
//
//   node --env-file=../../.env.local dictionary/find-lots.mjs
//
// Lots are shown by certificate number and buyer, never by the internal sample
// number. The output is for choosing .private/lots.json and goes nowhere else:
// it holds real names.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DAYS = 60
// The plan asks for three cuppers; --cuppers=2 widens the list when few lots have three.
const MIN_CUPPERS = Number(process.argv.find((a) => a.startsWith('--cuppers='))?.split('=')[1] ?? 3)
const CHUNK = 100

/** The app's own slug rules (src/lib/company-slug.ts, src/lib/utils.ts). */
export const companySlug = (name) => name.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export const numberSlug = (number) => number.replaceAll('/', '_')

/** @param {string} certificateNumber @param {string} buyerName */
export function certificatePaths(certificateNumber, buyerName) {
  const buyer = companySlug(buyerName)
  const number = numberSlug(certificateNumber)
  return { page: `/certificate/${buyer}/${number}`, pdf: `/api/certificate/${number}/pdf?buyer=${buyer}` }
}

/** Distinct cuppers per "sample|session", commodity and CVA scores apart. */
export function countCuppers(scores) {
  /** @type {Map<string, { commodity: Set<string>, cva: Set<string> }>} */
  const by = new Map()
  for (const s of scores) {
    if (!s.session_id || !s.cupper_id) continue
    const key = `${s.sample_id}|${s.session_id}`
    const entry = by.get(key) ?? { commodity: new Set(), cva: new Set() }
    ;(s.protocol === 'cva' ? entry.cva : entry.commodity).add(s.cupper_id)
    by.set(key, entry)
  }
  return by
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('run with: node --env-file=../../.env.local dictionary/find-lots.mjs')
  const { createClient } = await import('@supabase/supabase-js')
  const supabase = createClient(url, key, { auth: { persistSession: false } })

  const all = async (table, columns, filter = (q) => q, max = Infinity) => {
    const rows = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await filter(supabase.from(table).select(columns)).range(from, Math.min(from + 999, max - 1))
      if (error) throw new Error(`${table}: ${error.message}`)
      rows.push(...data)
      if (data.length < 1000 || rows.length >= max) return rows
    }
  }
  const byIds = async (table, columns, column, ids) => {
    const rows = []
    const unique = [...new Set(ids.filter(Boolean))]
    for (let i = 0; i < unique.length; i += CHUNK) {
      rows.push(...(await all(table, columns, (q) => q.in(column, unique.slice(i, i + CHUNK)))))
    }
    return rows
  }

  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString()
  const SAMPLE = 'id, sample_type, sample_category, status, workflow_stage, deleted_at, client_id, importer_id, exporter_id, seller_id, contract_id, quality_spec_id, supplier, lab_source_sample_id, container_nr, ico_number'

  const certificates = await all('certificates', 'id, sample_id, certificate_number, issued_at, status, is_rejected, compliance_violations, is_latest, voided_at', (q) => q.gte('issued_at', since).order('issued_at', { ascending: false }))
  const live = certificates.filter((c) => c.status === 'issued' && !c.voided_at && c.is_latest !== false)
  const samples = new Map((await byIds('samples', SAMPLE, 'id', live.map((c) => c.sample_id))).map((s) => [s.id, s]))
  const graded = new Set((await byIds('quality_assessments', 'sample_id, grading_finalized_at', 'sample_id', [...samples.keys()])).filter((q) => q.grading_finalized_at).map((q) => q.sample_id))
  const scores = await byIds('cupping_scores', 'sample_id, session_id, cupper_id, protocol', 'sample_id', [...samples.keys()])
  const cuppers = countCuppers(scores)
  const sessions = new Map((await byIds('cupping_sessions', 'id, session_type, status, finalized_at', 'id', scores.map((s) => s.session_id))).map((s) => [s.id, s]))

  // Specialty: the newest finished Coffee Value Assessment sessions.
  const cvaSessions = await all('cupping_sessions', 'id, session_type, status, finalized_at, sample_ids', (q) => q.eq('session_type', 'cva').eq('status', 'completed').not('finalized_at', 'is', null).order('finalized_at', { ascending: false }), 40)
  const cvaSampleIds = cvaSessions.flatMap((s) => s.sample_ids ?? [])
  for (const s of await byIds('samples', SAMPLE, 'id', cvaSampleIds)) samples.set(s.id, s)
  const cvaScores = countCuppers(await byIds('cupping_scores', 'sample_id, session_id, cupper_id, protocol', 'sample_id', cvaSampleIds))
  const cvaCertificates = new Map((await byIds('certificates', 'sample_id, certificate_number, status, voided_at', 'sample_id', cvaSampleIds)).filter((c) => !c.voided_at).map((c) => [c.sample_id, c.certificate_number]))

  // Contracts for the intake scene: buyer, seller and shipper all known.
  const contracts = await all('contracts', 'id, contract_number, contract_date, buyer_id, seller_id, shipper_id, volume_bags', (q) => q.eq('status', 'active').not('buyer_id', 'is', null).not('seller_id', 'is', null).not('shipper_id', 'is', null).order('contract_date', { ascending: false }), 25)

  const companyIds = [...samples.values()].flatMap((s) => [s.client_id, s.importer_id, s.exporter_id, s.seller_id]).concat(contracts.flatMap((c) => [c.buyer_id, c.seller_id, c.shipper_id]))
  const companies = new Map((await byIds('companies', 'id, name, fantasy_name', 'id', companyIds)).map((c) => [c.id, c.fantasy_name || c.name]))
  const name = (id) => (id ? companies.get(id) ?? '(unknown)' : '-')
  const usable = (s) => s && !s.deleted_at && s.sample_category !== 'other'

  console.log(`\n(a) Mainstream PSS lots, last ${DAYS} days: approved, grading finalized, ${MIN_CUPPERS}+ cuppers`)
  let shown = 0
  for (const c of live) {
    const s = samples.get(c.sample_id)
    if (!usable(s) || c.is_rejected || s.sample_type !== 'pss' || s.workflow_stage !== 'certified' || !graded.has(s.id)) continue
    const best = [...cuppers].filter(([k]) => k.startsWith(`${s.id}|`)).map(([k, v]) => ({ sessionId: k.split('|')[1], n: v.commodity.size })).filter((x) => sessions.get(x.sessionId)?.session_type !== 'cva').sort((a, b) => b.n - a.n)[0]
    if (!best || best.n < MIN_CUPPERS || !s.client_id || !s.exporter_id) continue
    const paths = certificatePaths(c.certificate_number, name(s.client_id))
    console.log(`  ${c.certificate_number} | ${name(s.client_id)} | cuppers ${best.n} | importer ${name(s.importer_id)} | seller ${name(s.seller_id)} | shipper ${name(s.exporter_id)} | contract ${s.contract_id ? 'yes' : 'no'} | container ${s.container_nr ? 'yes' : 'no'} | supplier ${s.supplier ? 'yes' : 'no'}`)
    console.log(`      sampleId ${s.id}  sessionId ${best.sessionId}  certificatePath ${paths.pdf}  page ${paths.page}`)
    console.log(`      roles: buyer ${s.client_id}  importer ${s.importer_id ?? '-'}  seller ${s.seller_id ?? '-'}  shipper ${s.exporter_id}`)
    if (++shown >= 40) break
  }

  console.log('\n(b) Specialty lots with a finished Coffee Value Assessment')
  shown = 0
  for (const session of cvaSessions) {
    for (const id of session.sample_ids ?? []) {
      const s = samples.get(id)
      if (!usable(s)) continue
      const n = cvaScores.get(`${id}|${session.id}`)?.cva.size ?? 0
      if (!n) continue
      console.log(`  ${cvaCertificates.get(id) ?? '(no certificate)'} | ${name(s.client_id)} | CVA cuppers ${n} | shipper ${name(s.exporter_id)} | finalized ${String(session.finalized_at).slice(0, 10)}`)
      console.log(`      sampleId ${id}  cvaSessionId ${session.id}`)
      if (++shown >= 12) break
    }
    if (shown >= 12) break
  }

  console.log(`\n(c) Rejected lots with a recorded reason, last ${DAYS} days`)
  shown = 0
  for (const c of live) {
    const s = samples.get(c.sample_id)
    const reasons = Array.isArray(c.compliance_violations) ? c.compliance_violations : []
    if (!usable(s) || !c.is_rejected || !reasons.length) continue
    console.log(`  ${c.certificate_number} | ${name(s.client_id)} | ${s.sample_type} | reasons ${reasons.length}: ${String(reasons[0]).slice(0, 90)}`)
    console.log(`      sampleId ${s.id}`)
    if (++shown >= 12) break
  }

  console.log('\n(d) Contracts for the intake scene (buyer, seller, shipper all set)')
  for (const c of contracts) {
    console.log(`  ${c.contract_number} | buyer ${name(c.buyer_id)} | seller ${name(c.seller_id)} | shipper ${name(c.shipper_id)}${c.shipper_id === c.seller_id ? ' (same as seller)' : ''} | bags ${c.volume_bags ?? '-'} | ${c.contract_date ?? ''}`)
  }

  console.log('\n(e) The shippers seen most often in that period (for the other-shipper names)')
  const tally = new Map()
  for (const c of live) {
    const s = samples.get(c.sample_id)
    if (usable(s) && s.exporter_id) tally.set(s.exporter_id, (tally.get(s.exporter_id) ?? 0) + 1)
  }
  for (const [id, n] of [...tally].sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log(`  ${n} certificates | ${name(id)} | ${id}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(String(error.message ?? error))
    process.exit(1)
  })
}
