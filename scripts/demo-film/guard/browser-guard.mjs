// Guard for the capture browser. Every request any page makes is classified
// (rules.mjs): Supabase reads are fetched and rewritten with invented
// identities, stored images become a blank pixel, writes are answered without
// being sent, everything else is aborted. Websockets other than the app's own
// never open.
//
// Responses from the local app are not rewritten here: its server guard has
// already rewritten what it read.

import { appendFileSync } from 'node:fs'
import { createSwapper } from './swap.mjs'
import { classify } from './rules.mjs'

/** @typedef {import('./swap.mjs').Dictionary} Dictionary */
/** @typedef {import('./rules.mjs').GuardConfig} GuardConfig */
/** @typedef {{ action: string, method: string, path: string, reason: string }} Blocked */

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
// A synthesised answer to a cross-origin request needs these, or the page's
// own CORS check rejects it.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
  'access-control-expose-headers': '*',
}

function hostOf(value) {
  try {
    return new URL(value).host
  } catch {
    return null
  }
}

function pathOf(value) {
  try {
    return new URL(value).pathname
  } catch {
    return String(value).slice(0, 80)
  }
}

/**
 * @param {import('playwright').BrowserContext} context
 * @param {{ dict: Dictionary, cfg: GuardConfig, logPath: string }} opts
 * @returns {Promise<{ blocked: () => Blocked[], reset: () => void }>}
 */
export async function installGuard(context, { dict, cfg, logPath }) {
  const swapper = createSwapper(dict)
  /** @type {Blocked[]} */
  const blocked = []
  const appHost = hostOf(cfg.appOrigin)

  /** @param {Blocked} entry */
  function record(entry) {
    blocked.push(entry)
    try {
      appendFileSync(logPath, JSON.stringify({ t: new Date().toISOString(), side: 'browser', ...entry }) + '\n')
    } catch {
      // The log is a convenience; blocked() is what the capture checks.
    }
  }

  await context.routeWebSocket(
    (url) => url.host !== appHost,
    (ws) => {
      record({ action: 'deny', method: 'WEBSOCKET', path: pathOf(ws.url()), reason: `websocket to ${hostOf(ws.url())}` })
      ws.close()
    },
  )

  await context.route('**/*', async (route) => {
    const request = route.request()
    const method = request.method()
    const original = request.url()
    const url = swapper.unswapText(original)
    const post = request.postData()
    const postData = post == null ? undefined : swapper.unswapText(post)

    /** @type {{ url?: string, postData?: string }} */
    const overrides = {}
    if (url !== original) overrides.url = url
    if (postData !== undefined && postData !== post) overrides.postData = postData

    const verdict = classify({ method, url }, cfg)
    try {
      switch (verdict.action) {
        case 'pass':
          return await route.continue(overrides)
        case 'placeholder':
          return await route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: PIXEL })
        case 'fake-ok':
          record({ action: 'fake-ok', method, path: pathOf(url), reason: verdict.reason })
          return await route.fulfill({ status: 201, contentType: 'application/json', headers: CORS, body: '[]' })
        case 'swap':
          return await rewrite(route, method, overrides, swapper)
        default:
          record({ action: 'deny', method, path: pathOf(url), reason: verdict.reason })
          return await route.abort('blockedbyclient')
      }
    } catch (error) {
      // A page that navigated away mid-request has nothing left to answer.
      if (!/closed|disposed|already handled/i.test(String(error))) {
        await route.abort('failed').catch(() => {})
      }
    }
  })

  return { blocked: () => [...blocked], reset: () => { blocked.length = 0 } }
}

/**
 * @param {import('playwright').Route} route
 * @param {string} method
 * @param {{ url?: string, postData?: string }} overrides
 * @param {ReturnType<typeof createSwapper>} swapper
 */
async function rewrite(route, method, overrides, swapper) {
  const response = await route.fetch(overrides)
  const status = response.status()
  if (method === 'HEAD' || status === 204 || status === 304) return route.fulfill({ response })

  const headers = { ...response.headers() }
  const type = (headers['content-type'] ?? '').toLowerCase()
  const json = type.includes('json')
  if (!json && !type.startsWith('text/')) return route.fulfill({ response })

  const text = await response.text()
  let body = text
  if (text !== '') {
    if (json) {
      try {
        body = JSON.stringify(swapper.swapJson(JSON.parse(text)))
      } catch {
        body = swapper.swapText(text)
      }
    } else {
      body = swapper.swapText(text)
    }
  }
  // route.fetch has already decompressed the body.
  delete headers['content-encoding']
  delete headers['content-length']
  return route.fulfill({ status, headers, body })
}
