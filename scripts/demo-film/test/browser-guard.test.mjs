import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import zlib from 'node:zlib'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { installGuard } from '../guard/browser-guard.mjs'

const ROW = [{ name: 'Serra Alta', certificate_number: 'SAG-011895/26' }]
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
  'access-control-expose-headers': '*',
}

/** A stub that records what reached it and accepts websocket upgrades. */
function makeStub(handler) {
  /** @type {Array<{ method: string, url: string, body: string }>} */
  const seen = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      if (req.method !== 'OPTIONS') seen.push({ method: req.method ?? '', url: req.url ?? '', body })
      if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end()
      handler(req, res)
    })
  })
  server.on('upgrade', (req, socket) => {
    seen.push({ method: 'UPGRADE', url: req.url ?? '', body: '' })
    const accept = createHash('sha1')
      .update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64')
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    )
  })
  return {
    seen,
    server,
    async listen() {
      await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)))
      return `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
    },
  }
}

const app = makeStub((req, res) => {
  if (req.url === '/api/name') return res.writeHead(200, { 'content-type': 'application/json' }).end('{"name":"Serra Alta"}')
  res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>app</title><p>ready</p>')
})
const supabase = makeStub((req, res) => {
  const path = (req.url ?? '').split('?')[0]
  if (path === '/rest/v1/empty') return res.writeHead(204, CORS).end()
  if (path === '/rest/v1/gz') {
    return res
      .writeHead(200, { ...CORS, 'content-type': 'application/json', 'content-encoding': 'gzip' })
      .end(zlib.gzipSync(JSON.stringify(ROW)))
  }
  res.writeHead(200, { ...CORS, 'content-type': 'application/json', 'content-range': '0-0/1' }).end(JSON.stringify(ROW))
})
const other = makeStub((_req, res) => res.writeHead(200, CORS).end('other'))

let APP = ''
let SB = ''
let OTHER = ''
let dir = ''
/** @type {import('playwright').Browser} */ let browser
/** @type {import('playwright').BrowserContext} */ let context
/** @type {import('playwright').Page} */ let page
/** @type {Awaited<ReturnType<typeof installGuard>>} */ let guard

before(async () => {
  APP = await app.listen()
  SB = await supabase.listen()
  OTHER = await other.listen()
  dir = mkdtempSync(join(tmpdir(), 'demo-film-browser-'))
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  context = await browser.newContext()
  guard = await installGuard(context, {
    dict: { seed: 'test-seed', names: { 'Serra Alta': 'Serra do Vale' }, reverse: { '91234/26': '41871/26' } },
    cfg: { supabaseOrigin: SB, appOrigin: APP, readRpcs: [], signIn: false },
    logPath: join(dir, 'guard.log'),
  })
  page = await context.newPage()
  await page.goto(APP + '/')
})

after(async () => {
  await browser?.close()
  for (const s of [app, supabase, other]) s.server.closeAllConnections?.(), s.server.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  app.seen.length = 0
  supabase.seen.length = 0
  other.seen.length = 0
  guard.reset()
})

/** Runs a fetch in the page and reports what the page saw. */
const pageFetch = (url, init) =>
  page.evaluate(
    async ([u, i]) => {
      try {
        const r = await fetch(u, i)
        return { status: r.status, text: await r.text(), range: r.headers.get('content-range') }
      } catch (e) {
        return { error: String(e) }
      }
    },
    [url, init ?? {}],
  )

/** Opens a websocket in the page and reports whether it opened. */
const pageSocket = (url) =>
  page.evaluate(
    (u) =>
      new Promise((resolve) => {
        const ws = new WebSocket(u)
        const done = (state) => resolve(state)
        ws.onopen = () => done('open')
        ws.onerror = () => done('error')
        ws.onclose = () => done('closed')
        setTimeout(() => done('timeout'), 3000)
      }),
    url,
  )

test('supabase GET is rewritten before the page sees it', async () => {
  const out = await pageFetch(`${SB}/rest/v1/samples?select=*`)
  const [row] = JSON.parse(out.text)
  assert.equal(row.name, 'Serra do Vale')
  assert.match(row.certificate_number, /^SAG-9\d{5}\/26$/)
  assert.equal(out.range, '0-0/1')
})

test('a gzip supabase response is rewritten and still readable', async () => {
  const out = await pageFetch(`${SB}/rest/v1/gz`)
  assert.equal(JSON.parse(out.text)[0].name, 'Serra do Vale')
})

test('supabase PATCH never leaves the browser', async () => {
  const out = await pageFetch(`${SB}/rest/v1/samples?id=eq.1`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: '{"a":1}',
  })
  assert.equal(supabase.seen.length, 0)
  assert.equal(out.status, 201)
  assert.equal(out.text, '[]')
  const blocked = guard.blocked()
  assert.equal(blocked.length, 1)
  assert.equal(blocked[0].action, 'fake-ok')
  assert.equal(blocked[0].path, '/rest/v1/samples')
  const line = JSON.parse(readFileSync(join(dir, 'guard.log'), 'utf8').trim().split('\n').pop())
  assert.equal(line.side, 'browser')
})

test('an unlisted rpc is denied and reported', async () => {
  const out = await pageFetch(`${SB}/rest/v1/rpc/issue_certificate_number`, { method: 'POST', body: '{}' })
  assert.ok(out.error)
  assert.equal(supabase.seen.length, 0)
  assert.match(guard.blocked()[0].reason, /issue_certificate_number/)
  assert.equal(guard.blocked()[0].action, 'deny')
})

test('an invented contract number is un-swapped on the way out', async () => {
  await pageFetch(`${SB}/rest/v1/contracts?contract_number=eq.91234%2F26`)
  assert.equal(supabase.seen.length, 1)
  assert.equal(supabase.seen[0].url, '/rest/v1/contracts?contract_number=eq.41871%2F26')
})

test('an invented contract number in a request body to the app is un-swapped', async () => {
  await pageFetch(`${APP}/api/lookup`, { method: 'POST', body: '{"contract":"91234/26"}' })
  assert.equal(app.seen.at(-1).body, '{"contract":"41871/26"}')
})

test('app responses are not rewritten', async () => {
  const out = await pageFetch(`${APP}/api/name`)
  assert.equal(JSON.parse(out.text).name, 'Serra Alta')
})

test('a third host is aborted', async () => {
  const out = await pageFetch(`${OTHER}/x`)
  assert.ok(out.error)
  assert.equal(other.seen.length, 0)
  assert.equal(guard.blocked()[0].action, 'deny')
})

test('a stored image is a blank pixel and never fetched', async () => {
  const size = await page.evaluate(
    (u) =>
      new Promise((resolve) => {
        const img = new Image()
        img.onload = () => resolve(`${img.naturalWidth}x${img.naturalHeight}`)
        img.onerror = () => resolve('error')
        img.src = u
      }),
    `${SB}/storage/v1/object/public/logos/x.png`,
  )
  assert.equal(size, '1x1')
  assert.equal(supabase.seen.length, 0)
})

test('a supabase websocket never opens and never reaches the server', async () => {
  const state = await pageSocket(SB.replace('http', 'ws') + '/realtime/v1/websocket')
  assert.notEqual(state, 'open')
  assert.equal(supabase.seen.length, 0)
})

test('the app websocket is left alone', async () => {
  const state = await pageSocket(APP.replace('http', 'ws') + '/ws')
  assert.equal(state, 'open')
})

test('empty 204 body does not throw', async () => {
  const out = await pageFetch(`${SB}/rest/v1/empty`)
  assert.equal(out.status, 204)
  assert.equal(out.text, '')
})

test('the log file exists after a block', async () => {
  await pageFetch(`${OTHER}/x`)
  assert.ok(existsSync(join(dir, 'guard.log')))
})
