// Builds the dictionary of real -> invented identities the guards swap with,
// and the list of real names the leak scan forbids.
//
//   node --env-file=../../.env.local dictionary/build-dictionary.mjs
//
// It reads the live lists of companies, contacts and profiles and the
// references of every lot, certificate and contract; .private/lots.json says
// which companies play the film's roles. It only reads, prints only counts and
// column names, and writes two files that never leave .private/:
//   dictionary.json   { seed, names, reverse }
//   real-names.json   every real value that must never be seen in a still

import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSwapper, certificatePattern, contractPattern } from '../guard/swap.mjs'
import { ROLES, ROLE_SHORT, SECOND_IMPORTER, OTHER_SHIPPERS, inventCompany, inventPerson, inventEmail, inventAddress, scramble } from './pool.mjs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}/

const EMAIL_COL = /email|e_mail/i
const PHONE_COL = /phone|mobile|whatsapp|fax/i
const TAX_COL = /tax|cnpj|vat|registration|document_|flo_id/i
const POSTAL_COL = /zip|postal/i
const ADDRESS_COL = /address|street/i
const NAME_COL = /name/i
const SHORT_NAME_COL = /fantasy|short|trade|display/i
const FIRST_NAME_COL = /first/i
const LAST_NAME_COL = /last|surname|family/i
const LOT_COL = /ref|number|nr|mark|ico|container|seal|lot|vessel|booking/i
const NOT_A_REFERENCE_COL = /size|type|count|weight/i

// Words that are places or the trade itself, not identities. A company or
// person recorded under one of these alone is not renamed: swapping the word
// everywhere would rewrite the lab cities and the product.
const NOT_AN_IDENTITY = new Set(['santos', 'colombia', 'guatemala', 'brazil', 'brasil', 'peru', 'coffee', 'cafe', 'wolthers'])

const fold = (text) => text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
// A company's name is an identity at any length ("OFI"). A lone first name, a
// surname or a lot mark under four letters is not, and as a whole-word swap it
// would rewrite ordinary words.
const usable = (v, min = 4) => typeof v === 'string' && v.trim().length >= min && !UUID.test(v.trim()) && !DATE.test(v.trim()) && !NOT_AN_IDENTITY.has(fold(v))
// A scrambled value becomes a whole-word key. A plain word, or a plain number
// short enough to be a year, a count or a postal code, would rewrite ordinary
// text everywhere, and identifies nobody.
// The same goes for a value with fewer than five letters and digits ("14/16"
// is a screen size, "RS-41" identifies nothing).
const scrambleable = (v) => /\d/.test(v) && !(/^\d+$/.test(v) && v.length < 7) && (v.match(/[\p{L}\p{N}]/gu) ?? []).length >= 5
// A value the swap's own patterns rewrite needs no entry. Any other shape of
// certificate or contract number gets one.
// A column named after email can hold a setting ("portal_email_policy"): only an address is one.
const isEmail = (k, v) => v.includes("@")
const patterned = (v) => certificatePattern().test(v) || contractPattern().test(v) || /^SAN-/i.test(v)

const WORD = /[\p{L}\p{N}]+/gu
const WORD_CHAR = /[\p{L}\p{N}]/u

/**
 * Finds which of a list of names occur in a text, the way the leak scan looks
 * for them: whole words, whatever the case or the accents.
 * @param {string[]} keys
 * @returns {(text: string) => string[]}
 */
function nameFinder(keys) {
  /** @type {Map<string, Array<{ key: string, norm: string, offset: number }>>} */
  const byFirstWord = new Map()
  for (const key of keys) {
    const norm = fold(key)
    WORD.lastIndex = 0
    const first = WORD.exec(norm)
    if (!first) continue
    const list = byFirstWord.get(first[0]) ?? []
    list.push({ key, norm, offset: first.index })
    byFirstWord.set(first[0], list)
  }
  return (text) => {
    const t = fold(text)
    const found = []
    for (const m of t.matchAll(/[\p{L}\p{N}]+/gu)) { // a fresh expression: matchAll starts where a shared one last stopped
      for (const c of byFirstWord.get(m[0]) ?? []) {
        const start = m.index - c.offset
        const end = start + c.norm.length
        if (start < 0 || !t.startsWith(c.norm, start)) continue
        if (start > 0 && WORD_CHAR.test(t[start - 1]) && WORD_CHAR.test(c.norm[0])) continue
        if (end < t.length && WORD_CHAR.test(t[end]) && WORD_CHAR.test(c.norm[c.norm.length - 1])) continue
        found.push(c.key)
      }
    }
    return found
  }
}

/** The names the film fixes by hand. A real name inside one of these cannot be invented away. */
const FILM_NAMES = [...Object.values(ROLES), ...Object.values(ROLE_SHORT), SECOND_IMPORTER, ...OTHER_SHIPPERS]
const MAX_TRIES = 400

/**
 * @param {{ seed: string, companies: object[], contacts: object[], profiles: object[], lotRows: object[],
 *           roles: { buyer?: string|null, importer?: string|null, shipper?: string|null, producer?: string|null, otherShippers?: string[] },
 *           intakeContract?: string|null, lotNameColumns?: string[], notIdentities?: string[] }} input
 *   `lotNameColumns` are the columns of the lot rows that hold a name as text (a farm, say).
 *   `notIdentities` are extra words that are not to be treated as a name (a first name that is also an ordinary word).
 * @returns {{ dict: import('../guard/swap.mjs').Dictionary, realNames: string[], shared: string[], usedColumns: string[], skippedColumns: string[] }}
 *   `realNames` is what the leak scan forbids. `shared` are single real words (a first name, say) that are
 *   also a word of one of the film's own names: they are still swapped, but the scan cannot forbid them.
 *   `skippedColumns` names every column that holds text the builder did not use, so a person can check
 *   by name that none of them carries an identity.
 */
export function buildDictionary({ seed, companies, contacts, profiles, lotRows, roles, intakeContract, lotNameColumns = [], notIdentities = [] }) {
  const notNames = new Set(notIdentities.map(fold))
  // Wolthers' own street, postal code, phone and tax id are shown as they are,
  // also when another company in the register shares them.
  const ownKey = (v) => fold(v).replace(/[\s,.;:]+$/, '')
  const own = new Set(companies.filter((c) => Object.entries(c).some(([k, v]) => NAME_COL.test(k) && typeof v === 'string' && /\bwolthers\b/i.test(v)))
    .flatMap((c) => Object.values(c).filter((v) => typeof v === 'string' && v.trim().length >= 4).map(ownKey)))
  const identity = (v, min) => usable(v, min) && !notNames.has(fold(v)) && !own.has(ownKey(v))
  /** @returns {Array<[string, string, boolean, number, string]>} */
  const scrambled = (v, k) => (scrambleable(v.trim()) ? [[v, scramble(seed, v.trim()), false, 4, k]] : [])
  const isWolthers = (row) => Object.entries(row).some(([k, v]) => NAME_COL.test(k) && typeof v === 'string' && /\bwolthers\b/i.test(v))
  const strings = (row) => Object.entries(row).filter(([, v]) => typeof v === 'string')

  const roleOf = new Map()
  for (const role of /** @type {const} */ (['buyer', 'importer', 'shipper', 'producer'])) {
    if (roles?.[role]) roleOf.set(roles[role], { long: ROLES[role], short: ROLE_SHORT[role] })
  }
  ;(roles?.otherShippers ?? []).forEach((id, i) => {
    const name = OTHER_SHIPPERS[i % OTHER_SHIPPERS.length]
    roleOf.set(id, { long: name, short: name })
  })

  // What each record needs. `pairs(n)` gives [real, invented] for try number n;
  // the real side never depends on n. `free` marks the invented values that
  // must not contain a real name (scrambled numbers cannot, by construction).
  // The last two entries are the shortest real value worth swapping and the column it came from.
  /** @type {Array<{ fixed?: boolean, company?: boolean, source: string, pairs: (n: number) => Array<[string, string, boolean, number, string]> }>} */
  const records = []
  /** @type {Map<string, (n: number) => string>} company id -> its invented long name */
  const companyName = new Map()

  for (const c of companies) {
    if (isWolthers(c)) {
      companyName.set(c.id, () => 'Wolthers')
      continue
    }
    const role = roleOf.get(c.id)
    const long = (n) => role?.long ?? inventCompany(seed, n ? `${c.id}#${n}` : c.id)
    companyName.set(c.id, long)
    records.push({
      fixed: Boolean(role),
      company: true,
      source: 'companies',
      pairs: (n) => strings(c).flatMap(([k, v]) => {
        if (isEmail(k, v)) return [[v, inventEmail('contact', long(n)), true, 4, k]]
        if (EMAIL_COL.test(k)) return []
        if (PHONE_COL.test(k) || TAX_COL.test(k) || POSTAL_COL.test(k)) return scrambled(v, k)
        if (ADDRESS_COL.test(k)) return [[v, inventAddress(seed, `${c.id}:${k}:${n}`), true, 4, k]]
        if (NAME_COL.test(k)) return [[v, role && SHORT_NAME_COL.test(k) ? role.short : long(n), true, 2, k]]
        return []
      }),
    })
  }

  // People: contacts and staff profiles.
  const people = (rows, staff, source) => {
    for (const p of rows) {
      const email = strings(p).find(([k]) => EMAIL_COL.test(k))?.[1]
      const wolthers = staff || /@wolthers\.com$/i.test(String(email ?? '').trim())
      records.push({
        source,
        pairs: (n) => {
          const person = inventPerson(seed, n ? `${p.id}#${n}` : p.id)
          const company = wolthers ? 'Wolthers' : companyName.get(p.company_id)?.(0) ?? inventCompany(seed, `mail:${p.id}:${n}`)
          return strings(p).flatMap(([k, v]) => {
            if (isEmail(k, v)) return [[v, inventEmail(person.name, company), true, 4, k]]
            if (EMAIL_COL.test(k)) return []
            if (PHONE_COL.test(k)) return scrambled(v, k)
            if (NAME_COL.test(k)) return [[v, FIRST_NAME_COL.test(k) ? person.first : LAST_NAME_COL.test(k) ? person.last : person.name, true, 4, k]]
            return []
          })
        },
      })
    }
  }
  people(contacts, false, 'contacts')
  people(profiles, true, 'profiles')

  // The chosen lots' own references: container, seal, ICO, marks, the buyer's
  // and the shipper's numbers. Certificate and contract numbers are swapped by
  // pattern, and tracking_number is a key that is never rewritten.
  for (const row of lotRows) {
    records.push({
      source: 'lots',
      pairs: (n) => strings(row).flatMap(([k, v]) => {
        const value = v.trim()
        if (k === 'tracking_number' || patterned(value)) return []
        if (lotNameColumns.includes(k)) return [[value, inventCompany(seed, `lot:${fold(value)}#${n}`), true, 4, k]]
        if (LOT_COL.test(k) && !NOT_A_REFERENCE_COL.test(k)) return scrambled(value, k)
        return []
      }),
    })
  }

  // Every real value that will be swapped, known before anything is invented.
  const realKeys = new Set()
  const usedColumns = new Set()
  for (const r of records) {
    for (const [real, , , min, column] of r.pairs(0)) {
      usedColumns.add(`${r.source}.${column}`)
      if (identity(real, min)) realKeys.add(real.trim())
    }
  }
  const realIn = nameFinder([...realKeys])

  // A real name inside one of the film's own names. A single word (a first
  // name, a surname) is swapped all the same and only leaves the scan's list;
  // a longer real name there means the film's name is too close to a real one.
  const shared = new Set()
  for (const film of FILM_NAMES) {
    for (const key of realIn(film)) {
      if (/\s/.test(key)) throw new Error(`the film's own name "${film}" contains a real name: rename it in pool.mjs`)
      shared.add(key)
    }
  }
  const clashes = (text) => realIn(text).some((key) => !shared.has(key))

  /** @type {Record<string, string>} */
  const names = {}
  const taken = new Set(FILM_NAMES.map(fold))
  for (const r of records) {
    let pairs = r.pairs(0)
    if (!r.fixed) {
      const ok = (list) => list.every(([, invented, free]) => !free || !clashes(invented)) &&
        (!r.company || list.every(([, invented, free]) => !free || invented.includes('@') || /\d/.test(invented) || !taken.has(fold(invented))))
      let n = 0
      while (!ok(pairs)) {
        if (++n > MAX_TRIES) throw new Error('could not invent a value free of real names: widen the lists in pool.mjs')
        pairs = r.pairs(n)
      }
      if (r.company) for (const [, invented, free] of pairs) if (free && !invented.includes('@') && !/\d/.test(invented)) taken.add(fold(invented))
    }
    for (const [real, invented, , min] of pairs) {
      const key = typeof real === 'string' ? real.trim() : ''
      if (!identity(key, min) || !invented || key in names || key === invented) continue
      names[key] = invented
    }
  }

  /** @type {Record<string, string>} */
  const reverse = {}
  if (intakeContract) {
    const invented = createSwapper({ seed, names: {}, reverse: {} }).swapText(intakeContract)
    if (invented !== intakeContract) reverse[invented] = intakeContract
  }

  // Text the builder left alone, by column name only. Keys and patterned numbers are handled elsewhere.
  const skipped = new Set()
  for (const [source, rows] of /** @type {const} */ ([['companies', companies], ['contacts', contacts], ['profiles', profiles], ['lots', lotRows]])) {
    for (const row of rows) {
      if (source === 'companies' && isWolthers(row)) continue
      for (const [k, v] of strings(row)) {
        const column = `${source}.${k}`
        const value = v.trim()
        if (k === 'tracking_number' || usedColumns.has(column) || value.length < 2 || UUID.test(value) || DATE.test(value) || patterned(value)) continue
        skipped.add(column)
      }
    }
  }

  return {
    dict: { seed, names, reverse },
    realNames: Object.keys(names).filter((k) => !shared.has(k)),
    shared: [...shared].filter((k) => k in names),
    usedColumns: [...usedColumns].sort(),
    skippedColumns: [...skipped].sort(),
  }
}

// ---------------------------------------------------------------------------
// Command line: read the live lists, build, write. Read-only.

const here = dirname(fileURLToPath(import.meta.url))
const PRIVATE = join(here, '../.private')

async function selectAll(supabase, table, columns = '*', filter = (q) => q) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await filter(supabase.from(table).select(columns)).range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

/**
 * How many certificate serials and contract numbers in these rows start with 9.
 * The swap and the scan both rest on the answer being none.
 * @param {object[]} rows
 */
export function nineSerials(rows) {
  let certificates = 0
  let contracts = 0
  for (const row of rows) {
    for (const v of Object.values(row)) {
      if (typeof v !== 'string') continue
      certificates += [...v.matchAll(certificatePattern())].filter((m) => !/SAN-$/i.test(m[1]) && m[2].startsWith('9')).length
      contracts += [...v.matchAll(contractPattern())].filter((m) => m[1].startsWith('9')).length
    }
  }
  return { certificates, contracts }
}

// Text columns of the lot tables that hold a name rather than a reference.
const LOT_NAME_COLUMNS = ['supplier', 'issued_to']

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('run with: node --env-file=../../.env.local dictionary/build-dictionary.mjs')
  const lotsPath = join(PRIVATE, 'lots.json')
  if (!existsSync(lotsPath)) throw new Error(`choose the lots first: ${lotsPath} is missing (see find-lots.mjs)`)
  const lots = JSON.parse(readFileSync(lotsPath, 'utf8'))
  const notNamesPath = join(PRIVATE, 'not-names.json')
  const notIdentities = existsSync(notNamesPath) ? JSON.parse(readFileSync(notNamesPath, 'utf8')) : []

  const { createClient } = await import('@supabase/supabase-js')
  const supabase = createClient(url, key, { auth: { persistSession: false } })

  // Lists on the film's screens show many lots, not only the chosen ones, so
  // the references of every lot, certificate and contract are replaced.
  const [companies, contacts, profiles, samples, certificates, contracts] = await Promise.all([
    selectAll(supabase, 'companies'),
    selectAll(supabase, 'contacts'),
    selectAll(supabase, 'profiles'),
    selectAll(supabase, 'samples'),
    selectAll(supabase, 'certificates', 'id, sample_id, certificate_number, issued_to'),
    selectAll(supabase, 'contracts', 'id, contract_number, seller_reference, buyer_reference'),
  ])
  const dropped = new Set(lots.lotSkipColumns ?? [])
  const lotRows = [...samples, ...certificates, ...contracts].map((row) =>
    dropped.size ? Object.fromEntries(Object.entries(row).filter(([k]) => !dropped.has(k))) : row,
  )

  // The promise the swap and the scan both rest on: no real serial or contract
  // number starts with 9, anywhere.
  const nine = nineSerials([...samples, ...certificates, ...contracts]) // every column, whatever lotSkipColumns drops
  if (nine.certificates) throw new Error(`${nine.certificates} real certificate serials start with 9: the invented range is not free`)
  if (nine.contracts) throw new Error(`${nine.contracts} real contract numbers start with 9: the invented range is not free`)
  if (lots.intakeContract && String(lots.intakeContract).startsWith('9')) throw new Error('the intake contract number starts with 9')

  const previous = existsSync(join(PRIVATE, 'dictionary.json')) ? JSON.parse(readFileSync(join(PRIVATE, 'dictionary.json'), 'utf8')) : null
  const seed = previous?.seed ?? randomBytes(32).toString('hex') // keep the seed, so a rebuilt dictionary names things the same way
  const { dict, realNames, shared, usedColumns, skippedColumns } = buildDictionary({
    seed, companies, contacts, profiles, lotRows, notIdentities,
    roles: lots.roles ?? {},
    intakeContract: lots.intakeContract ?? null,
    lotNameColumns: lots.lotNameColumns ?? LOT_NAME_COLUMNS,
  })

  mkdirSync(PRIVATE, { recursive: true })
  writeFileSync(join(PRIVATE, 'dictionary.json'), JSON.stringify(dict))
  writeFileSync(join(PRIVATE, 'real-names.json'), JSON.stringify(realNames))
  // Column names only, never a value: this is what a person reads to check the rules.
  console.log(`replaced columns: ${usedColumns.join(', ')}`)
  console.log(`text columns left alone: ${skippedColumns.join(', ')}`)
  console.log(`companies: ${companies.length}, people: ${contacts.length + profiles.length}, lot rows: ${lotRows.length}, names: ${realNames.length}, shared words: ${shared.length}, assertions: ok`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(String(error.message ?? error))
    process.exit(1)
  })
}
