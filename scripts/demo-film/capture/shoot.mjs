// The only way a picture is taken for the film.
//
// openCapture() opens Chrome with the browser guard already in place.
// shootScreen() and shootPdf() take a picture, keep the raw result under
// .private/raw/, and hand it to promote(): a still reaches docs/demo-film/stills/
// only if the guard blocked nothing that matters and the leak scan found
// nothing real in it.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { installGuard } from '../guard/browser-guard.mjs'
import { READ_RPCS } from '../guard/rules.mjs'
import { pdfToStills, promote } from '../scan/leak-scan.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const PRIVATE = join(here, '../.private')
export const APP_ORIGIN = 'http://localhost:3000'

/** @typedef {{ rawDir?: string, promote?: { stillsDir?: string, realNamesPath?: string, allowPath?: string } }} ShootEnv */
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */

/**
 * @param {{ signIn?: boolean, headless?: boolean, profileDir?: string, logPath?: string,
 *           dict?: import('../guard/swap.mjs').Dictionary, cfg?: { supabaseOrigin: string, appOrigin: string } }} [opts]
 *   Only `signIn` is used when shooting the film; the rest lets the tests point this at stand-ins.
 */
export async function openCapture(opts = {}) {
  const dict = opts.dict ?? JSON.parse(readFileSync(join(PRIVATE, 'dictionary.json'), 'utf8'))
  const supabaseOrigin = opts.cfg?.supabaseOrigin ?? process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!supabaseOrigin) throw new Error('run with: node --env-file=../../.env.local <script> (the database address is needed to guard it)')
  const cfg = { supabaseOrigin, appOrigin: opts.cfg?.appOrigin ?? APP_ORIGIN, readRpcs: READ_RPCS, signIn: Boolean(opts.signIn) }

  const context = await chromium.launchPersistentContext(opts.profileDir ?? join(PRIVATE, 'profile'), {
    channel: 'chrome',
    headless: opts.headless ?? false,
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
  })
  // The guard goes in before the first page asks for anything.
  const guard = await installGuard(context, { dict, cfg, logPath: opts.logPath ?? join(PRIVATE, 'guard.log') })
  const page = context.pages()[0] ?? (await context.newPage())
  return { context, page, guard, close: () => context.close() }
}

/** Everything a person could read on the page, including what sits in form fields. */
async function pageText(page) {
  return page.evaluate(() => {
    const parts = [document.body?.textContent ?? '']
    for (const el of document.querySelectorAll('input, textarea')) {
      const field = /** @type {HTMLInputElement} */ (el)
      if (field.type === 'password' || field.type === 'hidden') continue
      parts.push(field.value ?? '', field.placeholder ?? '')
    }
    for (const el of document.querySelectorAll('select')) {
      for (const option of /** @type {HTMLSelectElement} */ (el).selectedOptions) parts.push(option.textContent ?? '')
    }
    for (const el of document.querySelectorAll('img[alt], [title], [aria-label]')) {
      parts.push(el.getAttribute('alt') ?? '', el.getAttribute('title') ?? '', el.getAttribute('aria-label') ?? '')
    }
    return parts.filter(Boolean).join('\n')
  })
}

/**
 * @param {import('playwright').Page} page
 * @param {{ blocked: () => Array<{ action: string, method: string, path: string, reason: string }>, reset: () => void }} guard
 * @param {{ name: string, url: string, prepare?: (page: import('playwright').Page) => Promise<unknown>, clip?: Rect,
 *           expectQr?: boolean, viewport?: { width: number, height: number }, fullPage?: boolean }} shot
 * @param {ShootEnv} [env]
 */
export async function shootScreen(page, guard, shot, env = {}) {
  const rawDir = env.rawDir ?? join(PRIVATE, 'raw')
  guard.reset()
  await page.setViewportSize(shot.viewport ?? { width: 1600, height: 1000 })
  await page.goto(shot.url, { waitUntil: 'load' })
  // Pages that keep polling never go quiet; fifteen seconds of trying is enough.
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  if (shot.prepare) {
    await shot.prepare(page)
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
  }

  // A closed live-update socket carries no data and every page of the app opens
  // one; any other refused request means the page tried something the film must
  // not do, or is missing data it needed.
  const denied = guard.blocked().filter((b) => b.action === 'deny' && b.method !== 'WEBSOCKET')
  if (denied.length) {
    const lines = [...new Set(denied.map((b) => `  ${b.method} ${b.path} (${b.reason})`))].join('\n')
    throw new Error(`still "${shot.name}" was not taken: the guard refused\n${lines}`)
  }

  const text = await pageText(page)
  const png = await page.screenshot({ type: 'png', clip: shot.clip, fullPage: Boolean(shot.fullPage), animations: 'disabled', caret: 'hide' })
  mkdirSync(rawDir, { recursive: true })
  writeFileSync(join(rawDir, `${shot.name}.png`), png)
  writeFileSync(join(rawDir, `${shot.name}.txt`), text)
  await promote(shot.name, { png, text, expectQr: Boolean(shot.expectQr) }, env.promote)
}

/**
 * A document the app draws on its server. The request carries the capture
 * window's sign-in; the server guard is what swaps the identities in it.
 * @param {import('playwright').BrowserContext} context
 * @param {{ name: string, url: string, method?: 'GET'|'POST', body?: object, pages?: number[], expectQr?: boolean }} shot
 * @param {ShootEnv} [env]
 */
export async function shootPdf(context, shot, env = {}) {
  const rawDir = env.rawDir ?? join(PRIVATE, 'raw')
  const response = await context.request.fetch(shot.url, { method: shot.method ?? 'GET', data: shot.body, failOnStatusCode: false })
  if (!response.ok()) throw new Error(`document "${shot.name}" was not drawn: the app answered ${response.status()}`)
  const pdf = await response.body()
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new Error(`document "${shot.name}" is not a PDF (${response.headers()['content-type'] ?? 'no type'}): is the capture window signed in?`)
  }
  mkdirSync(rawDir, { recursive: true })
  writeFileSync(join(rawDir, `${shot.name}.pdf`), pdf)

  const stills = pdfToStills(pdf, 3)
  const wanted = shot.pages ?? stills.map((_, i) => i + 1)
  for (const n of wanted) {
    const still = stills[n - 1]
    if (!still) throw new Error(`document "${shot.name}" has ${stills.length} page${stills.length === 1 ? '' : 's'}, page ${n} was asked for`)
    writeFileSync(join(rawDir, `${shot.name}-p${n}.png`), still.png)
    writeFileSync(join(rawDir, `${shot.name}-p${n}.txt`), still.text)
    await promote(`${shot.name}-p${n}`, { png: still.png, text: still.text, expectQr: Boolean(shot.expectQr) }, env.promote)
  }
}
