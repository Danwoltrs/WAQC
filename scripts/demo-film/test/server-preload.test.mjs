import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import zlib from 'node:zlib'
import { execFile } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const PRELOAD = join(here, '../guard/server-preload.mjs')
const CHILD = join(here, 'fixtures/child.mjs')
const ROW = [{ name: 'Serra Alta', certificate_number: 'SAG-011895/26' }]

/** @type {http.Server} */ let stub
/** @type {Array<{ method: string, url: string }>} */ let seen = []
let base = ''
let dir = ''
let dictPath = ''
let logPath = ''

before(async () => {
  stub = http.createServer((req, res) => {
    seen.push({ method: req.method ?? '', url: req.url ?? '' })
    const path = (req.url ?? '').split('?')[0]
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'content-type': 'application/json', 'content-range': '0-0/1' }).end()
    } else if (path === '/rest/v1/samples') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-range': '0-0/1' })
      res.end(JSON.stringify(ROW))
    } else if (path === '/rest/v1/gz') {
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
      res.end(zlib.gzipSync(JSON.stringify(ROW)))
    } else if (path === '/rest/v1/empty') {
      res.writeHead(204).end()
    } else if (path === '/rest/v1/csv') {
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-range': '0-0/1' })
      res.end('name\nSerra Alta\n')
    } else {
      res.writeHead(200, { 'content-type': 'application/json' }).end('"reached the stub"')
    }
  })
  stub.on('upgrade', (req, socket) => {
    seen.push({ method: 'UPGRADE', url: req.url ?? '' })
    socket.destroy()
  })
  await new Promise((r) => stub.listen(0, '127.0.0.1', () => r(undefined)))
  const address = /** @type {import('node:net').AddressInfo} */ (stub.address())
  base = `http://127.0.0.1:${address.port}`
  dir = mkdtempSync(join(tmpdir(), 'demo-film-guard-'))
  dictPath = join(dir, 'dictionary.json')
  logPath = join(dir, 'guard.log')
  writeFileSync(dictPath, JSON.stringify({ seed: 'test-seed', names: { 'Serra Alta': 'Serra do Vale' }, reverse: {} }))
})

after(() => {
  stub.close()
  rmSync(dir, { recursive: true, force: true })
})

/** @param {string} name @param {{ guarded?: boolean, supabase?: string }} [opts] */
function run(name, opts = {}) {
  seen = []
  if (existsSync(logPath)) rmSync(logPath)
  const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: opts.supabase ?? base, DEMO_FILM_LOG: logPath }
  delete env.DEMO_FILM_DICT
  delete env.NODE_OPTIONS
  if (opts.guarded !== false) env.DEMO_FILM_DICT = dictPath
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ['--import', PRELOAD, CHILD, name], { env }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${err.message}\n${stderr}`))
      resolve(JSON.parse(stdout.trim().split('\n').pop() ?? '{}'))
    })
  })
}
const log = () => (existsSync(logPath) ? readFileSync(logPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [])

test('GET rest is fetched and rewritten', async () => {
  const out = await run('get')
  assert.equal(out.status, 200)
  const [row] = JSON.parse(out.text)
  assert.equal(row.name, 'Serra do Vale')
  assert.match(row.certificate_number, /^SAG-9\d{5}\/26$/)
  assert.equal(out.contentRange, '0-0/1')
  assert.equal(seen.length, 1)
})

test('a gzip response is rewritten and still readable', async () => {
  const out = await run('gzip')
  assert.equal(JSON.parse(out.text)[0].name, 'Serra do Vale')
})

test('PATCH rest never reaches the stub and answers 201 []', async () => {
  const out = await run('patch')
  assert.equal(seen.length, 0)
  assert.equal(out.status, 201)
  assert.equal(out.text, '[]')
  assert.equal(log()[0].action, 'fake-ok')
  assert.equal(log()[0].path, '/rest/v1/samples')
})

test('a write passed as a Request object is stopped too', async () => {
  const out = await run('request-object')
  assert.equal(seen.length, 0)
  assert.equal(out.status, 201)
})

test('unlisted rpc is denied and logged with its name', async () => {
  const out = await run('rpc')
  assert.equal(seen.length, 0)
  assert.equal(out.error.code, 'DEMO_FILM_DENIED')
  const [line] = log()
  assert.equal(line.action, 'deny')
  assert.equal(line.side, 'server')
  assert.match(line.reason, /issue_certificate_number/)
})

test('storage GET answers a PNG without reaching the stub', async () => {
  const out = await run('storage')
  assert.equal(seen.length, 0)
  assert.deepEqual(out.head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.equal(out.contentType, 'image/png')
})

test('204 passes through with an empty body', async () => {
  const out = await run('empty')
  assert.equal(out.status, 204)
  assert.equal(out.bytes, 0)
  assert.equal(out.error, undefined)
})

test('HEAD passes through with its headers', async () => {
  const out = await run('head')
  assert.equal(out.status, 200)
  assert.equal(out.bytes, 0)
  assert.equal(out.contentRange, '0-0/1')
})

test('text/csv is rewritten as text, content-range kept', async () => {
  const out = await run('csv')
  assert.equal(out.text, 'name\nSerra do Vale\n')
  assert.equal(out.contentRange, '0-0/1')
})

test('fetch to another host is denied', async () => {
  const out = await run('other-host')
  assert.equal(out.error.code, 'DEMO_FILM_DENIED')
  assert.match(log()[0].reason, /example\.com/)
})

test('raw socket to another host is refused', async () => {
  const out = await run('socket')
  assert.equal(out.connected, undefined)
  assert.equal(out.error.code, 'DEMO_FILM_DENIED')
})

test('raw socket to loopback is allowed', async () => {
  const out = await run('socket-loopback')
  assert.equal(out.connected, true)
})

test('without DEMO_FILM_DICT nothing is wrapped', async () => {
  const out = await run('patch', { guarded: false })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].method, 'PATCH')
  assert.equal(JSON.parse(out.text)[0].name, 'Serra Alta') // reached the stub, and not rewritten
})

test('an http.request to Supabase is refused: only the guarded fetch may talk to it', async () => {
  const out = await run('http-request')
  assert.equal(seen.length, 0)
  assert.equal(out.error.code, 'DEMO_FILM_DENIED')
  assert.equal(log()[0].action, 'deny')
})

test('the named import of http.request is refused too', async () => {
  const out = await run('http-request-named')
  assert.equal(seen.length, 0)
  assert.equal(out.error.code, 'DEMO_FILM_DENIED')
})

test('a server-side WebSocket to Supabase is refused', async () => {
  const out = await run('websocket')
  assert.equal(out.connected, undefined)
  assert.equal(seen.length, 0)
  assert.equal(out.error.code, 'DEMO_FILM_DENIED')
})

test('the Supabase host is allowed on its own port only', async () => {
  const out = await run('socket-supabase-other-port', { supabase: 'https://example.com' })
  assert.equal(out.connected, undefined)
  assert.equal(out.error.code, 'DEMO_FILM_DENIED')
})

test('http.request still works without the guard', async () => {
  const out = await run('http-request', { guarded: false })
  assert.equal(out.status, 200)
  assert.equal(seen.length, 1)
})
