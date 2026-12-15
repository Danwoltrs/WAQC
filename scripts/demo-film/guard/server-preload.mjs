// Guard for the local app server while the film is captured. Loaded before
// anything else with:
//
//   NODE_OPTIONS="--import /abs/path/server-preload.mjs"
//
// With DEMO_FILM_DICT unset it does nothing. With it set:
//   - every fetch is classified (rules.mjs): Supabase reads are fetched and
//     rewritten with invented identities (swap.mjs), stored images become a
//     blank pixel, writes are answered without being sent, everything else is
//     refused;
//   - every socket to a host other than loopback, Supabase and the font hosts
//     is refused, so nothing reaches mail, OCR or SQL Server by another road.
//
// It fails closed: if the dictionary cannot be read, the process does not start.

import net from 'node:net'
import { readFileSync, appendFileSync } from 'node:fs'
import { createSwapper } from './swap.mjs'
import { classify, READ_RPCS } from './rules.mjs'

const DICT_PATH = process.env.DEMO_FILM_DICT

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0'])
const FONT_HOSTS = new Set(['fonts.gstatic.com', 'fonts.googleapis.com'])

function denied(reason) {
  return Object.assign(new Error(`demo-film guard: ${reason}`), { code: 'DEMO_FILM_DENIED' })
}

/** @param {{ action: string, method: string, path: string, reason: string }} entry */
function log(entry) {
  const file = process.env.DEMO_FILM_LOG
  if (!file) return
  try {
    appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), side: 'server', ...entry }) + '\n')
  } catch {
    // The log is a convenience; the guard itself does not depend on it.
  }
}

function config() {
  return {
    supabaseOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    appOrigin: process.env.DEMO_FILM_APP_ORIGIN ?? 'http://localhost:3000',
    readRpcs: READ_RPCS,
    signIn: false,
  }
}

function pathOf(url) {
  try {
    return new URL(url).pathname
  } catch {
    return String(url).slice(0, 80)
  }
}

function installFetchGuard(swapper) {
  const inner = globalThis.fetch

  globalThis.fetch = async function guardedFetch(input, init) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
    const verdict = classify({ method, url }, config())

    switch (verdict.action) {
      case 'pass':
        return inner(input, init)
      case 'placeholder':
        return new Response(PIXEL, { status: 200, headers: { 'content-type': 'image/png' } })
      case 'fake-ok':
        log({ action: 'fake-ok', method, path: pathOf(url), reason: verdict.reason })
        return new Response('[]', { status: 201, headers: { 'content-type': 'application/json' } })
      case 'swap':
        return rewrite(await inner(input, init), method, swapper)
      default:
        log({ action: 'deny', method, path: pathOf(url), reason: verdict.reason })
        throw denied(verdict.reason)
    }
  }
}

/** @param {Response} res @param {string} method @param {ReturnType<typeof createSwapper>} swapper */
async function rewrite(res, method, swapper) {
  if (method === 'HEAD' || res.status === 204 || res.status === 304 || !res.body) return res
  const type = (res.headers.get('content-type') ?? '').toLowerCase()
  const json = type.includes('json')
  if (!json && !type.startsWith('text/')) return res

  const text = await res.text()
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
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  return new Response(body, { status: res.status, statusText: res.statusText, headers })
}

function installSocketGuard() {
  const connect = net.Socket.prototype.connect

  function allowed(host) {
    const name = String(host).toLowerCase()
    if (LOOPBACK.has(name) || FONT_HOSTS.has(name)) return true
    try {
      return name === new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').hostname
    } catch {
      return false
    }
  }

  net.Socket.prototype.connect = function guardedConnect(...args) {
    // net.connect() passes its already-normalised [options, callback] array.
    const first = Array.isArray(args[0]) ? args[0][0] : args[0]
    let host
    if (first && typeof first === 'object') {
      if (first.path === undefined && first.port !== undefined) host = first.host ?? 'localhost'
    } else if (typeof first === 'number' || (typeof first === 'string' && /^\d+$/.test(first))) {
      host = typeof args[1] === 'string' ? args[1] : 'localhost'
    }
    if (host !== undefined && !allowed(host)) {
      log({ action: 'deny', method: 'CONNECT', path: String(host), reason: `socket to ${host}` })
      const error = denied(`socket to ${host}`)
      process.nextTick(() => this.destroy(error))
      return this
    }
    return connect.apply(this, args)
  }
}

if (DICT_PATH) {
  const swapper = createSwapper(JSON.parse(readFileSync(DICT_PATH, 'utf8')))
  installFetchGuard(swapper)
  installSocketGuard()
}
