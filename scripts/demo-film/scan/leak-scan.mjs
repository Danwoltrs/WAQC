// The check every still must pass before it may enter the film.
//
// The swap layer makes real identities unlikely to appear. This file is what
// makes it safe: it reads the text behind a still (page text or PDF text) and
// every QR code in its pixels, and refuses the still if anything real is there.
// promote() is the only way into docs/demo-film/stills/.
//
// What it cannot see: logos and photographs. Those are checked by eye.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as mupdf from 'mupdf'
import jsQRModule from 'jsqr'
import { PNG } from 'pngjs'
import { certificatePattern, contractPattern } from '../guard/swap.mjs'

const jsQR = /** @type {any} */ (jsQRModule).default ?? jsQRModule
const here = dirname(fileURLToPath(import.meta.url))

export const SAFE_QR_URL = 'https://www.wolthers.com'
export const DEFAULT_STILLS_DIR = join(here, '../../../docs/demo-film/stills')
export const DEFAULT_REAL_NAMES = join(here, '../.private/real-names.json')
export const DEFAULT_ALLOW = join(here, '../.private/scan-allow.json')
export const DEFAULT_RAW_DIR = join(here, '../.private/raw')

const WORD = /[\p{L}\p{N}]+/gu
const WORD_CHAR = /[\p{L}\p{N}]/u
const SAN = /SAN-\d{4,6}\/\d{2}/gi
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g
const EMOJI = /\p{Emoji_Presentation}/gu

/** Same letters whatever the case, the accents or the line breaks. @param {string} text */
export function normalise(text) {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** @typedef {{ kind: 'name'|'san'|'certificate'|'contract'|'email'|'emoji'|'qr'|'qr-missing', match: string }} Finding */

/**
 * @param {string} text
 * @param {{ realNames: string[], allow?: string[] }} opts
 * @returns {Finding[]}
 */
export function scanText(text, { realNames, allow = [] }) {
  /** @type {Finding[]} */
  const findings = []
  const allowed = new Set(allow.map(normalise))
  const flat = text.replace(/\s+/g, ' ')
  const norm = normalise(text)

  // Real names, indexed by first word so thousands of names cost one pass.
  /** @type {Map<string, Array<{ name: string, offset: number }>>} */
  const byFirstWord = new Map()
  for (const raw of realNames) {
    const name = normalise(String(raw))
    if (name.length < 2) continue // what counts as a name is the dictionary builder's decision
    WORD.lastIndex = 0
    const first = WORD.exec(name)
    if (!first) continue
    const list = byFirstWord.get(first[0]) ?? []
    list.push({ name, offset: first.index })
    byFirstWord.set(first[0], list)
  }
  const seenNames = new Set()
  WORD.lastIndex = 0
  for (let m = WORD.exec(norm); m; m = WORD.exec(norm)) {
    for (const c of byFirstWord.get(m[0]) ?? []) {
      const start = m.index - c.offset
      const end = start + c.name.length
      if (start < 0 || !norm.startsWith(c.name, start)) continue
      if (start > 0 && WORD_CHAR.test(norm[start - 1]) && WORD_CHAR.test(c.name[0])) continue
      if (end < norm.length && WORD_CHAR.test(norm[end]) && WORD_CHAR.test(c.name[c.name.length - 1])) continue
      if (seenNames.has(c.name) || allowed.has(c.name)) continue
      seenNames.add(c.name)
      findings.push({ kind: 'name', match: c.name })
    }
  }

  for (const m of flat.matchAll(SAN)) findings.push({ kind: 'san', match: m[0] })
  // Also the way an address or a file name writes it: 011895_26.
  for (const m of flat.matchAll(certificatePattern('\\/_'))) {
    if (!/SAN-$/i.test(m[1]) && !m[2].startsWith('9')) findings.push({ kind: 'certificate', match: m[0] })
  }
  for (const m of flat.matchAll(contractPattern())) {
    if (!m[1].startsWith('9')) findings.push({ kind: 'contract', match: m[0] })
  }
  for (const m of flat.matchAll(EMAIL)) {
    const domain = m[1].toLowerCase()
    if (domain !== 'wolthers.com' && !domain.endsWith('.example')) findings.push({ kind: 'email', match: m[0] })
  }
  for (const m of flat.matchAll(EMOJI)) findings.push({ kind: 'emoji', match: m[0] })

  return findings.filter((f) => !allowed.has(normalise(f.match)))
}

/** @param {{ data: Buffer, width: number, height: number }} image */
function decodeRegion(image, x, y, w, h, scale) {
  const W = w * scale
  const H = h * scale
  const out = new Uint8ClampedArray(W * H * 4)
  for (let row = 0; row < H; row++) {
    const srcRow = y + Math.floor(row / scale)
    for (let col = 0; col < W; col++) {
      const src = (srcRow * image.width + x + Math.floor(col / scale)) * 4
      const dst = (row * W + col) * 4
      out[dst] = image.data[src]
      out[dst + 1] = image.data[src + 1]
      out[dst + 2] = image.data[src + 2]
      out[dst + 3] = 255
    }
  }
  const found = jsQR(out, W, H, { inversionAttempts: 'dontInvert' })
  return found && found.data ? found.data : null
}

/**
 * Every QR payload readable in the image. The whole image is tried first, then
 * overlapping tiles at three sizes (the smallest enlarged), because one decode
 * pass finds one code and misses small ones in a large still.
 * @param {Buffer} png
 * @returns {string[]}
 */
export function decodeQrCodes(png) {
  const image = PNG.sync.read(png)
  const found = new Set()
  const whole = decodeRegion(image, 0, 0, image.width, image.height, 1)
  if (whole) found.add(whole)
  for (const [tile, scale] of /** @type {const} */ ([[1024, 1], [512, 1], [256, 2]])) {
    if (image.width <= tile && image.height <= tile && scale === 1) continue
    const step = tile / 2
    for (let y = 0; y < image.height; y += step) {
      for (let x = 0; x < image.width; x += step) {
        const w = Math.min(tile, image.width - x)
        const h = Math.min(tile, image.height - y)
        if (w < 40 || h < 40) continue
        const data = decodeRegion(image, x, y, w, h, scale)
        if (data) found.add(data)
      }
    }
  }
  return [...found]
}

/**
 * @param {{ png: Buffer, text: string, expectQr: boolean, realNames: string[], allow?: string[] }} input
 * @returns {{ ok: boolean, findings: Finding[], qr: string[] }}
 */
export function scanStill({ png, text, expectQr, realNames, allow }) {
  const findings = scanText(text, { realNames, allow })
  const qr = decodeQrCodes(png)
  for (const payload of qr) {
    if (payload !== SAFE_QR_URL) findings.push({ kind: 'qr', match: payload })
  }
  if (expectQr && qr.length === 0) findings.push({ kind: 'qr-missing', match: 'a QR code was expected and none could be read' })
  return { ok: findings.length === 0, findings, qr }
}

/**
 * @param {Buffer} pdf
 * @param {number} scale  1 is 72 dpi
 * @returns {Array<{ png: Buffer, text: string }>}
 */
export function pdfToStills(pdf, scale) {
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf')
  const pages = []
  try {
    for (let i = 0; i < doc.countPages(); i++) {
      const page = doc.loadPage(i)
      const pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true)
      pages.push({ png: Buffer.from(pixmap.asPNG()), text: page.toStructuredText().asText() })
      pixmap.destroy()
      page.destroy()
    }
  } finally {
    doc.destroy()
  }
  return pages
}

/**
 * Checks a still and, only if it is clean, writes it into the film's stills
 * folder and records it in manifest.json.
 * @param {string} name
 * @param {{ png: Buffer, text: string, expectQr: boolean }} input
 * @param {{ stillsDir?: string, realNamesPath?: string, allowPath?: string }} [opts]
 */
export async function promote(name, input, opts = {}) {
  const stillsDir = opts.stillsDir ?? DEFAULT_STILLS_DIR
  const realNamesPath = opts.realNamesPath ?? DEFAULT_REAL_NAMES
  const allowPath = opts.allowPath ?? DEFAULT_ALLOW
  if (!existsSync(realNamesPath)) {
    throw new Error(`cannot check "${name}": the list of real names is missing (${realNamesPath}). Build the dictionary first.`)
  }
  const realNames = JSON.parse(readFileSync(realNamesPath, 'utf8'))
  const allow = existsSync(allowPath) ? JSON.parse(readFileSync(allowPath, 'utf8')) : []

  const result = scanStill({ ...input, realNames, allow })
  if (!result.ok) {
    const lines = result.findings.map((f) => `  ${f.kind}: ${f.match}`).join('\n')
    throw new Error(`still "${name}" is not clean and was not added to the film:\n${lines}`)
  }

  mkdirSync(stillsDir, { recursive: true })
  writeFileSync(join(stillsDir, `${name}.png`), input.png)
  const manifestPath = join(stillsDir, 'manifest.json')
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : []
  const entry = {
    name,
    sha256: createHash('sha256').update(input.png).digest('hex'),
    qr: result.qr,
    checkedAt: new Date().toISOString(),
  }
  const next = [...manifest.filter((e) => e.name !== name), entry].sort((a, b) => a.name.localeCompare(b.name))
  writeFileSync(manifestPath, JSON.stringify(next, null, 2) + '\n')
}

/**
 * The last look before the film is built: every picture in the stills folder
 * must be one that promote() let in, unchanged since, and must still pass the
 * scan against the list of real names as it is now.
 * @param {{ stillsDir?: string, rawDir?: string, realNamesPath?: string, allowPath?: string }} [opts]
 * @returns {string[]} one line per problem; empty when every still is sound
 */
export function recheckStills(opts = {}) {
  const stillsDir = opts.stillsDir ?? DEFAULT_STILLS_DIR
  const rawDir = opts.rawDir ?? DEFAULT_RAW_DIR
  const realNamesPath = opts.realNamesPath ?? DEFAULT_REAL_NAMES
  const allowPath = opts.allowPath ?? DEFAULT_ALLOW
  if (!existsSync(realNamesPath)) throw new Error(`cannot check the stills: the list of real names is missing (${realNamesPath})`)
  const realNames = JSON.parse(readFileSync(realNamesPath, 'utf8'))
  const allow = existsSync(allowPath) ? JSON.parse(readFileSync(allowPath, 'utf8')) : []
  const manifestPath = join(stillsDir, 'manifest.json')
  /** @type {Array<{ name: string, sha256: string, qr: string[] }>} */
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : []

  const problems = []
  const listed = new Set(manifest.map((e) => e.name))
  for (const file of existsSync(stillsDir) ? readdirSync(stillsDir).sort() : []) {
    if (file.endsWith('.png') && !listed.has(file.slice(0, -4))) problems.push(`${file.slice(0, -4)}: not in the manifest`)
  }
  for (const entry of manifest) {
    const pngPath = join(stillsDir, `${entry.name}.png`)
    const textPath = join(rawDir, `${entry.name}.txt`)
    if (!existsSync(pngPath)) {
      problems.push(`${entry.name}: the picture is missing`)
      continue
    }
    const png = readFileSync(pngPath)
    if (createHash('sha256').update(png).digest('hex') !== entry.sha256) {
      problems.push(`${entry.name}: changed since it was checked`)
      continue
    }
    if (!existsSync(textPath)) {
      problems.push(`${entry.name}: its text was not kept, it cannot be checked again`)
      continue
    }
    const result = scanStill({ png, text: readFileSync(textPath, 'utf8'), expectQr: (entry.qr ?? []).length > 0, realNames, allow })
    for (const f of result.findings) problems.push(`${entry.name}: ${f.kind}: ${f.match}`)
  }
  return problems
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = recheckStills()
  console.log(problems.length ? problems.join('\n') : 'every still is in the manifest, unchanged, and clean')
  if (problems.length) process.exitCode = 1
}
