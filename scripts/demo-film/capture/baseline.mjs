// Proof that the capture wrote nothing to the live database.
//
//   node --env-file=../../.env.local capture/baseline.mjs          before the app starts: save the reading
//   node --env-file=../../.env.local capture/baseline.mjs check    afterwards: read again and compare
//
// For each table the film's screens could touch it reads the number of rows
// and the time of the newest change. It only reads, and prints only counts and
// times. The lab is live, so a difference is not proof of a write by the
// capture: check who made it. The download log must not have moved at all
// unless someone downloaded a certificate meanwhile.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const FILE = join(here, '../.private/baseline.json')

/** Table -> the column that says when a row last changed. */
const TABLES = {
  samples: 'updated_at',
  certificates: 'updated_at',
  quality_assessments: 'updated_at',
  cupping_sessions: 'updated_at',
  cupping_scores: 'updated_at',
  sample_events: 'created_at', // the certificate download and send log
}

/** @typedef {Record<string, { count: number, newest: string | null }>} Reading */

/** @param {Reading} before @param {Reading} after @returns {string[]} one line per difference */
export function compareBaseline(before, after) {
  const lines = []
  for (const [table, was] of Object.entries(before)) {
    const now = after[table]
    if (!now) lines.push(`${table}: not read the second time`)
    else if (now.count !== was.count) lines.push(`${table}: ${was.count} rows before, ${now.count} after`)
    else if (now.newest !== was.newest) lines.push(`${table}: newest change moved from ${was.newest} to ${now.newest}`)
  }
  return lines
}

async function read() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('run with: node --env-file=../../.env.local capture/baseline.mjs')
  const { createClient } = await import('@supabase/supabase-js')
  const supabase = createClient(url, key, { auth: { persistSession: false } })
  /** @type {Reading} */
  const reading = {}
  for (const [table, column] of Object.entries(TABLES)) {
    const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true })
    if (error) throw new Error(`${table}: ${error.message}`)
    const { data, error: e2 } = await supabase.from(table).select(column).order(column, { ascending: false, nullsFirst: false }).limit(1)
    if (e2) throw new Error(`${table}.${column}: ${e2.message}`)
    reading[table] = { count: count ?? 0, newest: data[0]?.[column] ?? null }
  }
  return reading
}

async function main() {
  const reading = await read()
  if (process.argv[2] !== 'check') {
    mkdirSync(dirname(FILE), { recursive: true })
    writeFileSync(FILE, JSON.stringify({ at: new Date().toISOString(), reading }, null, 2))
    for (const [table, r] of Object.entries(reading)) console.log(`${table}: ${r.count} rows, newest ${r.newest}`)
    return
  }
  if (!existsSync(FILE)) throw new Error('no baseline was saved before the capture')
  const saved = JSON.parse(readFileSync(FILE, 'utf8'))
  const lines = compareBaseline(saved.reading, reading)
  console.log(lines.length ? lines.join('\n') : `nothing changed since ${saved.at}`)
  if (lines.length) process.exitCode = 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(String(error.message ?? error))
    process.exit(1)
  })
}
