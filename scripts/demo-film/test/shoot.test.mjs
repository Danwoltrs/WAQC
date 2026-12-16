import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openCapture, shootScreen, shootPdf } from '../capture/shoot.mjs'

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

/** The smallest PDF that says something. */
function tinyPdf(text) {
  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let body = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((o, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

let supabaseOrigin = ''
const html = (body) => `<!doctype html><title>app</title><body>${body}</body>`
const pages = {
  '/clean': () => html('<h1>Alder &amp; Finch</h1><p>Certificate SAF-900412/26</p>'),
  '/reads': () => html(`<p id="out">loading</p><script>fetch('${supabaseOrigin}/rest/v1/samples?select=name').then(r => r.json()).then(rows => { document.getElementById('out').textContent = rows[0].name })</script>`),
  '/calls-unknown-rpc': () => html(`<p>Alder</p><script>fetch('${supabaseOrigin}/rest/v1/rpc/issue_certificate', { method: 'POST', body: '{}' }).catch(() => {})</script>`),
  '/shows-real-name': () => html('<p>Shipped by Serra Alta</p>'),
  '/real-name-in-a-field': () => html('<p>Shipper</p><input value="Serra Alta"><select><option selected>Kestrel Bay</option></select>'),
  '/live-updates': () => html(`<p>Alder</p><script>new WebSocket('${supabaseOrigin.replace('http', 'ws')}/realtime/v1/websocket')</script>`),
  '/late': () => html(`<p id="out">Alder</p>`),
  '/long': () => html('<p>Alder</p><div style="height:3000px"></div><p>Finch</p>'),
}

const app = http.createServer((req, res) => {
  const path = (req.url ?? '').split('?')[0]
  if (path === '/pdf/clean') return res.writeHead(200, { 'content-type': 'application/pdf' }).end(tinyPdf('Alder and Finch SAF-900412/26'))
  if (path === '/pdf/real') return res.writeHead(200, { 'content-type': 'application/pdf' }).end(tinyPdf('Serra Alta'))
  if (path === '/pdf/broken') return res.writeHead(500, { 'content-type': 'text/html' }).end('<h1>Internal Server Error</h1>')
  if (path === '/pdf/login') return res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Sign in</h1>')
  const page = pages[path]
  if (!page) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': 'text/html' }).end(page())
})
const supabase = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end()
  res.writeHead(200, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify([{ name: 'Serra Alta' }]))
})

const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)))

let dir = ''
let appOrigin = ''
/** @type {Awaited<ReturnType<typeof openCapture>>} */
let capture
/** @type {{ rawDir: string, promote: { stillsDir: string, realNamesPath: string, allowPath: string } }} */
let env

before(async () => {
  appOrigin = await listen(app)
  supabaseOrigin = await listen(supabase)
  dir = mkdtempSync(join(tmpdir(), 'shoot-'))
  writeFileSync(join(dir, 'real-names.json'), JSON.stringify(['Serra Alta']))
  env = { rawDir: join(dir, 'raw'), promote: { stillsDir: join(dir, 'stills'), realNamesPath: join(dir, 'real-names.json'), allowPath: join(dir, 'none.json') } }
  capture = await openCapture({
    headless: true,
    profileDir: join(dir, 'profile'),
    logPath: join(dir, 'guard.log'),
    dict: { seed: 's', names: { 'Serra Alta': 'Serra do Vale' }, reverse: {} },
    cfg: { supabaseOrigin, appOrigin },
  })
})

after(async () => {
  await capture?.close()
  await new Promise((r) => app.close(() => r(undefined)))
  await new Promise((r) => supabase.close(() => r(undefined)))
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const stills = () => (existsSync(env.promote.stillsDir) ? readdirSync(env.promote.stillsDir).filter((f) => f.endsWith('.png')) : [])
const manifest = () => JSON.parse(readFileSync(join(env.promote.stillsDir, 'manifest.json'), 'utf8'))

test('a clean page is promoted, listed in the manifest, and kept raw with its text', async () => {
  await shootScreen(capture.page, capture.guard, { name: 't-clean', url: `${appOrigin}/clean` }, env)
  assert.ok(stills().includes('t-clean.png'))
  assert.ok(manifest().some((e) => e.name === 't-clean'))
  assert.ok(existsSync(join(env.rawDir, 't-clean.png')))
  assert.match(readFileSync(join(env.rawDir, 't-clean.txt'), 'utf8'), /Alder & Finch/)
})

test('the still is taken at twice the viewport, in the size asked for', async () => {
  await shootScreen(capture.page, capture.guard, { name: 't-phone', url: `${appOrigin}/clean`, viewport: { width: 390, height: 844 } }, env)
  const png = readFileSync(join(env.promote.stillsDir, 't-phone.png'))
  assert.equal(png.readUInt32BE(16), 780)
  assert.equal(png.readUInt32BE(20), 1688)
})

test('fullPage takes the whole length of a page that scrolls', async () => {
  await shootScreen(capture.page, capture.guard, { name: 't-long', url: `${appOrigin}/long`, viewport: { width: 390, height: 844 }, fullPage: true }, env)
  const png = readFileSync(join(env.promote.stillsDir, 't-long.png'))
  assert.equal(png.readUInt32BE(16), 780)
  assert.ok(png.readUInt32BE(20) > 6000)
})

test('what the page reads from the database arrives with the invented name', async () => {
  await shootScreen(capture.page, capture.guard, { name: 't-reads', url: `${appOrigin}/reads` }, env)
  assert.match(readFileSync(join(env.rawDir, 't-reads.txt'), 'utf8'), /Serra do Vale/)
})

test('a page that triggered a denied request is refused, and the request is named', async () => {
  await assert.rejects(
    shootScreen(capture.page, capture.guard, { name: 't-denied', url: `${appOrigin}/calls-unknown-rpc` }, env),
    /issue_certificate/,
  )
  assert.ok(!stills().includes('t-denied.png'))
})

test('a page whose text holds a real name is not promoted', async () => {
  await assert.rejects(shootScreen(capture.page, capture.guard, { name: 't-real', url: `${appOrigin}/shows-real-name` }, env), /not clean/)
  assert.ok(!stills().includes('t-real.png'))
})

test('a real name typed into a field is read as page text too', async () => {
  await assert.rejects(shootScreen(capture.page, capture.guard, { name: 't-field', url: `${appOrigin}/real-name-in-a-field` }, env), /not clean/)
  assert.ok(!stills().includes('t-field.png'))
})

test('a closed live-update socket does not refuse the still', async () => {
  await shootScreen(capture.page, capture.guard, { name: 't-live', url: `${appOrigin}/live-updates` }, env)
  assert.ok(stills().includes('t-live.png'))
})

test('prepare runs before the picture and its changes are scanned', async () => {
  const prepare = (page) => page.evaluate(() => { document.getElementById('out').textContent = 'Serra Alta' })
  await assert.rejects(shootScreen(capture.page, capture.guard, { name: 't-late', url: `${appOrigin}/late`, prepare }, env), /not clean/)
})

test('a still that must carry a QR code is refused without one', async () => {
  await assert.rejects(shootScreen(capture.page, capture.guard, { name: 't-noqr', url: `${appOrigin}/clean`, expectQr: true }, env), /not clean/)
})

test('a PDF page is promoted as <name>-p<N>', async () => {
  await shootPdf(capture.context, { name: 't-doc', url: `${appOrigin}/pdf/clean` }, env)
  assert.ok(stills().includes('t-doc-p1.png'))
  assert.ok(manifest().some((e) => e.name === 't-doc-p1'))
  assert.ok(existsSync(join(env.rawDir, 't-doc.pdf')))
})

test('a PDF that names a real company is not promoted', async () => {
  await assert.rejects(shootPdf(capture.context, { name: 't-realdoc', url: `${appOrigin}/pdf/real` }, env), /not clean/)
  assert.ok(!stills().includes('t-realdoc-p1.png'))
})

test('a failed or non-PDF answer is an error, not a still', async () => {
  await assert.rejects(shootPdf(capture.context, { name: 't-broken', url: `${appOrigin}/pdf/broken` }, env), /500/)
  await assert.rejects(shootPdf(capture.context, { name: 't-login', url: `${appOrigin}/pdf/login` }, env), /not a PDF/)
})

test('asking for a page the PDF does not have is an error', async () => {
  await assert.rejects(shootPdf(capture.context, { name: 't-short', url: `${appOrigin}/pdf/clean`, pages: [2] }, env), /has 1 page/)
})
