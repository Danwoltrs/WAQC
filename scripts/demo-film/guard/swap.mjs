// Rewrites real identities into invented ones. Pure: no I/O, no globals.
//
// Three kinds of value are rewritten:
//   1. dictionary names (companies, people, emails, phones, addresses, lot
//      references) by exact, case-insensitive, whole-token match;
//   2. certificate numbers, by pattern: the six-digit serial is replaced;
//   3. contract numbers, by pattern: the five-digit number is replaced.
// A number of any other shape is a dictionary name (the builder adds it).
// Invented serials always start with 9, which no real one does, so the leak
// scan can tell them apart and a second pass leaves them alone.
//
// Never rewritten: tracking_number (SAN-ddddd/yy). It is a join key and the
// sys link depends on it; it must simply never be shown.

import { createHmac } from 'node:crypto'

/** @typedef {{ seed: string, names: Record<string,string>, reverse: Record<string,string> }} Dictionary */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const WORD = /[\p{L}\p{N}]+/gu
const WORD_CHAR = /[\p{L}\p{N}]/u

// The shapes the live register holds: an optional prefix of up to three parts
// ("SAG-", "R-BR-", "ABCD-", "DK2-"), a six-digit serial, an optional origin
// suffix ("-BR") and the year. Contracts are five digits and the year, often
// followed by a suffix ("QC", "A.2"), which is kept. Each call gives a fresh
// pattern, so no two callers share a position.
// Groups: 1 prefix, 2 serial, 3 the rest.
export const certificatePattern = (separator = '\\/') =>
  new RegExp(`((?:[A-Z][A-Z0-9]{0,5}-){0,3})(?<!\\d)(\\d{6})((?:-[A-Z]{2,3})?[${separator}]\\d{2})(?![\\d/])`, 'gi')
// Groups: 1 number, 2 the year.
export const contractPattern = () => /(?<![A-Za-z]-)(?<![\d/])\b(\d{5})(\/\d{2})(?![\d/])/g

/**
 * Lower case that never changes the length of the text, so an index into the
 * folded text is an index into the original. A letter whose lower case is
 * longer ('İ') is kept as it is, in names and in text alike, so it still matches.
 * @param {string} text
 */
function fold(text) {
  const lower = text.toLowerCase()
  if (lower.length === text.length) return lower
  let out = ''
  for (const ch of text) {
    const l = ch.toLowerCase()
    out += l.length === ch.length ? l : ch
  }
  return out
}

/**
 * An invented serial of the same length whose first digit is 9.
 * @param {string} seed
 * @param {string} digits
 */
export function inventSerial(seed, digits) {
  if (digits.startsWith('9')) return digits
  const mac = createHmac('sha256', seed).update(digits).digest()
  let out = '9'
  for (let i = 0; out.length < digits.length; i++) out += String(mac[i % mac.length] % 10)
  return out
}

/** @param {Dictionary} dict */
export function createSwapper(dict) {
  const { seed } = dict

  // Index every name by its first word, so a text is scanned once, word by
  // word, instead of once per name (there are thousands of names).
  /** @type {Map<string, Array<{ lower: string, offset: number, to: string }>>} */
  const byFirstWord = new Map()
  for (const [from, to] of Object.entries(dict.names ?? {})) {
    const lower = fold(from)
    WORD.lastIndex = 0
    const first = WORD.exec(lower)
    if (!first) continue
    const list = byFirstWord.get(first[0]) ?? []
    list.push({ lower, offset: first.index, to })
    byFirstWord.set(first[0], list)
  }
  for (const list of byFirstWord.values()) list.sort((a, b) => b.lower.length - a.lower.length)

  const reverse = Object.entries(dict.reverse ?? {}).sort((a, b) => b[0].length - a[0].length)

  /** @param {string} text */
  function swapNames(text) {
    if (byFirstWord.size === 0) return text
    const lower = fold(text)
    let out = ''
    let copied = 0
    WORD.lastIndex = 0
    for (let m = WORD.exec(lower); m; m = WORD.exec(lower)) {
      const candidates = byFirstWord.get(m[0])
      if (!candidates) continue
      for (const c of candidates) {
        const start = m.index - c.offset
        if (start < copied) continue
        const end = start + c.lower.length
        if (!lower.startsWith(c.lower, start)) continue
        if (start > 0 && WORD_CHAR.test(lower[start - 1]) && WORD_CHAR.test(c.lower[0])) continue
        if (end < lower.length && WORD_CHAR.test(lower[end]) && WORD_CHAR.test(c.lower[c.lower.length - 1])) continue
        out += text.slice(copied, start) + c.to
        copied = end
        WORD.lastIndex = end
        break
      }
    }
    return out + text.slice(copied)
  }

  /** @param {string} text */
  function swapText(text) {
    if (typeof text !== 'string' || text === '') return text
    return swapNames(text)
      .replace(certificatePattern(), (whole, prefix, serial, rest) =>
        /SAN-$/i.test(prefix) ? whole : prefix + inventSerial(seed, serial) + rest)
      .replace(contractPattern(), (_whole, serial, year) => inventSerial(seed, serial) + year)
  }

  /**
   * @template T
   * @param {T} value
   * @param {string} [key]
   * @returns {T}
   */
  function swapJson(value, key) {
    if (typeof value === 'string') {
      if (key === 'tracking_number') return value
      if (UUID.test(value)) return value
      // Images cannot be read by the leak scan: logos, photographs and signatures go.
      if ((key && /logo|photo|avatar/i.test(key)) || value.startsWith('data:image/')) return /** @type {any} */ (null)
      return /** @type {any} */ (swapText(value))
    }
    if (Array.isArray(value)) return /** @type {any} */ (value.map((v) => swapJson(v, key)))
    if (value && typeof value === 'object') {
      /** @type {Record<string, unknown>} */
      const out = {}
      for (const [k, v] of Object.entries(value)) out[k] = swapJson(v, k)
      return /** @type {any} */ (out)
    }
    return value
  }

  /** Turns the few invented values the capture types back into real ones. @param {string} text */
  function unswapText(text) {
    if (typeof text !== 'string' || reverse.length === 0) return text
    let out = text
    for (const [invented, real] of reverse) {
      out = out.split(invented).join(real)
      const encoded = encodeURIComponent(invented)
      if (encoded !== invented) out = out.split(encoded).join(encodeURIComponent(real))
    }
    return out
  }

  return { swapText, swapJson, unswapText }
}
