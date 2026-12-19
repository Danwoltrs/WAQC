import { sampleFields } from './sample-fields'
import { canonicalVariety, joinVarieties, splitVarieties } from './varieties'

/**
 * Reading a sample sleeve: staff photograph the bag a lot came in and the
 * label prefills the lot's fields. This file holds what both ends share: the
 * fields a sleeve can fill, how a reading is cleaned, and how it lands in a
 * form the staff may already have typed into.
 */

export const SLEEVE_FIELDS = [
  'name', 'quality', 'farm', 'producer', 'origin', 'region', 'altitude', 'process', 'crop_year', 'screen', 'exporter', 'reference', 'variety',
] as const

export type SleeveField = (typeof SLEEVE_FIELDS)[number]

export interface SleeveRead {
  fields: Partial<Record<SleeveField, string>>
  /** Filled, but hard to read (handwriting, blur, cut off): worth a look. */
  unsure: SleeveField[]
  /** Everything legible on the label, line by line. */
  text: string | null
}

/** At most this many photos of one sleeve per reading. */
export const MAX_SLEEVE_PHOTOS = 4

export const SLEEVE_PROMPT = `You are reading the label of a green coffee sample bag (a "sleeve"), photographed in a coffee lab. When there are several photos they show the same bag.

Fill in what the label says about the lot.
- Use only what is written. Leave a field out when the label does not say it. Never guess.
- Labels are often in Portuguese or Spanish. Give process and quality in English trade terms. Keep names of farms, people, companies and places as written, with accents, in normal capitalisation (Fazenda Santa Inês, not FAZENDA SANTA INÊS).
- name: the lot's name or mark as printed. When there is none, build a short one from what is printed, the way a trader would: region, type, screen, cup. Example: "Cerrado NY2 17/18 Fine Cup".
- quality: grade, screen and cup together, e.g. "NY2 17/18 SS FC" or "NY3/4 Rio"; take the screen from its own line when the label prints it apart. "Sundry" (mixed varieties) belongs here, not in varieties: "Sundry NY2 17/18". Cup terms: Estritamente Mole = Strictly Soft, Mole = Soft, Apenas Mole = Softish, Dura = Hard, Riada = Rioy, Bebida Fina = Fine Cup.
- farm: farm or estate (Fazenda, Sítio, Finca, Hacienda).
- producer: grower, producer or cooperative.
- origin: the country, in English (Brazil, Colombia). Only when written, or certain from the region.
- region: growing region or municipality (Cerrado Mineiro, Sul de Minas, Mogiana, Huila).
- altitude: metres above sea level, numbers only, e.g. "1100-1250".
- process: Natural, Pulped natural (CD, cereja descascado), Washed (lavado), Semi-washed, Honey, or as written for any other (e.g. Anaerobic natural).
- crop_year: like "25/26" (Safra 2025/2026 is 25/26).
- screen: the sieve without the label word, e.g. "17/18" or "16 up".
- exporter: the company that sent the sample (letterhead, logo, "Exportador").
- reference: the sample's number, handwritten too. A PSS or SS number keeps its word: "PSS 119/2026". Otherwise the sample, lot or contract number without the label word (Lote, Ref, Amostra, Contrato).
- varieties: a list, e.g. ["Yellow Catuaí", "Mundo Novo"]. Catuaí Amarelo is Yellow Catuaí, Bourbon Vermelho is Red Bourbon. Only plant varieties: never Sundry, Mixed or a grade, even on a line headed "Variety".
- unsure: the names of the fields you filled but could not read with confidence.
- text: the label's lines as written, at most 10 short lines.`

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim()

const PROCESSES: [RegExp, string][] = [
  [/^(natural|dry|dry process(ed)?|seco|via seca|terreiro)$/, 'Natural'],
  [/^(pulped natural|cd|cereja descascad[oa]|descascad[oa]|semi dry)$/, 'Pulped natural'],
  [/^(washed|fully washed|lavado|despolpado|wet process(ed)?|via umida)$/, 'Washed'],
  [/^(semi ?washed|semi ?lavado|wet hulled)$/, 'Semi-washed'],
  [/^(honey|mel)$/, 'Honey'],
]

/** "Cereja descascado" → "Pulped natural"; one it doesn't know keeps its words. */
export function cleanProcess(v: string): string {
  const f = fold(v).replace(/-/g, ' ')
  for (const [re, name] of PROCESSES) if (re.test(f)) return name
  return v.charAt(0).toUpperCase() + v.slice(1)
}

/** "Safra 2025/2026" → "25/26". */
export function cleanCrop(v: string): string {
  const s = v.replace(/^(safra|crop|cosecha|harvest)\s*:?\s*/i, '').trim()
  const m = s.match(/^(?:20)?(\d{2})\s*[/\-–]\s*(?:20)?(\d{2})$/)
  return m ? `${m[1]}/${m[2]}` : s
}

/** "Peneira 17/18" → "17/18", "Pen. 16 acima" → "16 up". */
export function cleanScreen(v: string): string {
  return v
    .replace(/^(?:peneira|pen\.?|screen|scr\.?|p(?:\.|\s+|(?=\d))|#)\s*:?\s*/i, '')
    .replace(/\bacima\b/i, 'up')
    .trim()
}

/** Words for "mixed varieties": a quality term, never a variety. */
const MIXED = /^(sundry|sundries|mixed|mixed varieties|various|v[aá]rias|variadas|diversas|diversos|misturad[oa]s?|blend)\b\s*[-–:]?\s*(.*)$/i
const SCREEN_IN = /\b\d{2}\s*\/\s*\d{2}\b|\b\d{2}\s*(?:up|\+)|\bPB\b/i

/**
 * One quality line the way the trade writes it: "NY 2" → "NY2", the screen
 * after the grade when the label printed it apart, "Sundry" in front.
 */
export function cleanQuality(quality: string | null, screen: string | null, mixed: string | null): string | null {
  let q = (quality ?? '').replace(/\bny\s*(?=\d)/gi, 'NY').replace(/\s+/g, ' ').trim()
  if (screen && !SCREEN_IN.test(q)) {
    const grade = /\bNY\d(?:\s*\/\s*\d)?/.exec(q)
    q = grade ? `${q.slice(0, grade.index + grade[0].length)} ${screen}${q.slice(grade.index + grade[0].length)}` : q && `${q} ${screen}`
  }
  if (mixed && !new RegExp(`\\b${mixed}\\b`, 'i').test(q)) q = `${mixed} ${q}`
  return q.replace(/\s+/g, ' ').trim() || null
}

const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'del', 'la', 'las', 'los', 'y', 'of', 'and'])

/** "FAZENDA SANTA INÊS" → "Fazenda Santa Inês"; anything not shouted stays. */
export function unshout(v: string): string {
  const letters = v.replace(/[^\p{L}]/gu, '')
  if (letters.length < 4 || letters !== letters.toUpperCase()) return v
  return v
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/^\p{L}/u, (c) => c.toUpperCase())))
    .join(' ')
}

const COUNTRIES: Record<string, string> = { brasil: 'Brazil', etiopia: 'Ethiopia', mexico: 'Mexico', peru: 'Peru' }

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null)

/** A model's answer, cleaned into lot fields: unknown keys dropped, Portuguese terms mapped, lengths capped. */
export function normalizeSleeve(raw: unknown): SleeveRead {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const pick: Record<string, string | null> = {}
  for (const k of SLEEVE_FIELDS) pick[k] = str(r[k])

  const listed: unknown[] = Array.isArray(r.varieties) ? r.varieties : [r.varieties ?? r.variety]
  // "Sundry NY 2" under Variety is a quality: the word goes to the quality, the rest too when it has none
  let mixed: string | null = null
  const plants: string[] = []
  for (const v of listed.map(str).flatMap((x) => splitVarieties(x))) {
    const m = MIXED.exec(v)
    if (!m) plants.push(v)
    else {
      mixed ??= /^sundr/i.test(m[1]) ? 'Sundry' : m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()
      if (m[2] && !pick.quality) pick.quality = m[2]
    }
  }
  pick.variety = joinVarieties(plants.map(canonicalVariety))
  if (pick.process) pick.process = cleanProcess(pick.process)
  if (pick.crop_year) pick.crop_year = cleanCrop(pick.crop_year)
  if (pick.screen) pick.screen = cleanScreen(pick.screen)
  pick.quality = cleanQuality(pick.quality, pick.screen, mixed)
  // Sundry lots are natural preparation as a rule: said, not printed, so worth a look
  const assumed: SleeveField[] = []
  if (mixed === 'Sundry' && !pick.process) {
    pick.process = 'Natural'
    assumed.push('process')
  }
  if (pick.origin) pick.origin = COUNTRIES[fold(pick.origin)] ?? unshout(pick.origin)
  for (const k of ['farm', 'producer', 'region'] as const) if (pick[k]) pick[k] = unshout(pick[k]!)

  const cleaned = sampleFields(pick)
  const fields: SleeveRead['fields'] = {}
  for (const k of SLEEVE_FIELDS) if (cleaned[k]) fields[k] = cleaned[k]!
  const unsure = [...new Set([...(Array.isArray(r.unsure) ? r.unsure : []), ...assumed])]
    .map((k) => (k === 'varieties' ? 'variety' : k))
    .filter((k): k is SleeveField => (SLEEVE_FIELDS as readonly string[]).includes(k as string) && !!fields[k as SleeveField])
  const text = typeof r.text === 'string' ? r.text.trim().slice(0, 4000) || null : null
  return { fields, unsure, text }
}

/** How a field got its value from a photo; staff edits clear it. */
export type SleeveMarks = Partial<Record<SleeveField, 'read' | 'unsure'>>

/**
 * Lay a reading over the form. Empty fields and fields an earlier photo filled
 * take the new value; whatever the staff typed themselves stays.
 */
export function applySleeveRead<T extends Record<SleeveField, string | null>>(
  form: T,
  marks: SleeveMarks,
  read: SleeveRead,
): { form: T; marks: SleeveMarks; filled: SleeveField[] } {
  const next = { ...form }
  const nextMarks = { ...marks }
  const filled: SleeveField[] = []
  for (const k of SLEEVE_FIELDS) {
    const value = read.fields[k]
    if (!value) continue
    if (form[k]?.trim() && !marks[k]) continue
    ;(next as Record<SleeveField, string | null>)[k] = value
    nextMarks[k] = read.unsure.includes(k) ? 'unsure' : 'read'
    filled.push(k)
  }
  return { form: next, marks: nextMarks, filled }
}
