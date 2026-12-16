import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import QRCode from 'qrcode'
import { PNG } from 'pngjs'
import { scanText, decodeQrCodes, scanStill, pdfToStills, promote, recheckStills, SAFE_QR_URL } from '../scan/leak-scan.mjs'

const realNames = ['Serra Alta Exportadora', 'João Pereira', 'Café Três Irmãos']
const kinds = (findings) => findings.map((f) => f.kind)

/** A white PNG of the given size, optionally with another PNG pasted in. */
function canvas(width, height, paste) {
  const png = new PNG({ width, height })
  png.data.fill(255)
  if (paste) {
    const src = PNG.sync.read(paste.png)
    PNG.bitblt(src, png, 0, 0, src.width, src.height, paste.x, paste.y)
  }
  return PNG.sync.write(png)
}
const qr = (text, width = 300) => QRCode.toBuffer(text, { type: 'png', width, margin: 2 })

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

test('clean invented text passes', () => {
  const text =
    'Serra do Vale Exportadora SAG-912345/26 R-SAG-900001/26 contract 91234/26 ' +
    'rui@serradovale.example qualitycontrol@wolthers.com'
  assert.deepEqual(scanText(text, { realNames }), [])
})

test('a real name fails in any case', () => {
  assert.deepEqual(kinds(scanText('from SERRA ALTA EXPORTADORA today', { realNames })), ['name'])
})

test('a real name fails without its accents', () => {
  assert.deepEqual(kinds(scanText('Joao Pereira', { realNames })), ['name'])
  assert.deepEqual(kinds(scanText('CAFE TRES IRMAOS', { realNames })), ['name'])
})

test('a real name fails when wrapped', () => {
  assert.deepEqual(kinds(scanText('Serra Alta\n   Exportadora', { realNames })), ['name'])
})

test('a real name inside a longer word does not fail', () => {
  assert.deepEqual(scanText('Serra Alta Exportadoras', { realNames }), [])
})

test('a short real name is scanned for as a whole word', () => {
  // Three-letter trade names are real identities; what counts as a name is the dictionary builder's call.
  assert.deepEqual(kinds(scanText('Shipped by OFI today', { realNames: ['OFI'] })), ['name'])
  assert.deepEqual(scanText('a profile of the lot', { realNames: ['OFI'] }), [])
})

test('a one-letter name is never scanned for', () => {
  assert.deepEqual(scanText('Lot A arrived', { realNames: ['A'] }), [])
})

test('SAN fails, once, as SAN', () => {
  assert.deepEqual(kinds(scanText('ref SAN-00700/26', { realNames })), ['san'])
})

test('a certificate serial not starting with 9 fails', () => {
  const f = scanText('SAG-011895/26 and R-SAG-011793/26', { realNames })
  assert.deepEqual(kinds(f), ['certificate', 'certificate'])
  assert.equal(f[0].match, 'SAG-011895/26')
})

test('a contract number not starting with 9 fails', () => {
  const f = scanText('Contract 41871/26', { realNames })
  assert.deepEqual(kinds(f), ['contract'])
  assert.equal(f[0].match, '41871/26')
})

test('a date is not a contract number', () => {
  assert.deepEqual(scanText('15/12/26, 2026-12-15, 15/12/2026, 12/2026', { realNames }), [])
})

test('an outside email fails, wolthers.com and .example pass', () => {
  assert.deepEqual(kinds(scanText('write to joao@serraalta.com.br', { realNames })), ['email'])
  assert.deepEqual(scanText('anna@wolthers.com, rui@serradovale.example', { realNames }), [])
})

test('an emoji fails', () => {
  assert.deepEqual(kinds(scanText('Approved \u{2705}', { realNames })), ['emoji'])
  assert.deepEqual(scanText('Approved ✓ © 2026', { realNames }), [])
})

test('allow list silences one exact finding only', () => {
  const text = 'Serra Alta Exportadora and João Pereira'
  const f = scanText(text, { realNames, allow: ['Serra Alta Exportadora'] })
  assert.deepEqual(kinds(f), ['name'])
  assert.equal(f[0].match.toLowerCase(), 'joao pereira')
})

test('QR: safe address passes', async () => {
  const png = canvas(600, 600, { png: await qr(SAFE_QR_URL), x: 100, y: 100 })
  const out = scanStill({ png, text: '', expectQr: true, realNames })
  assert.deepEqual(out.qr, ['https://www.wolthers.com'])
  assert.equal(out.ok, true)
})

test('QR: any other payload fails, expected or not', async () => {
  const png = canvas(600, 600, { png: await qr('https://qc.wolthers.com/certificate/x/SAG-011895_26'), x: 100, y: 100 })
  assert.equal(scanStill({ png, text: '', expectQr: true, realNames }).ok, false)
  assert.equal(scanStill({ png, text: '', expectQr: false, realNames }).ok, false)
})

test('QR: expected but none decodable fails', () => {
  const out = scanStill({ png: canvas(400, 400), text: '', expectQr: true, realNames })
  assert.equal(out.ok, false)
  assert.deepEqual(kinds(out.findings), ['qr-missing'])
})

test('QR: none expected and none present passes', () => {
  assert.equal(scanStill({ png: canvas(400, 400), text: 'Serra do Vale', expectQr: false, realNames }).ok, true)
})

test('QR: a small code in a large still is still found', async () => {
  const png = canvas(3200, 2000, { png: await qr(SAFE_QR_URL, 120), x: 2700, y: 1500 })
  assert.deepEqual(decodeQrCodes(png), ['https://www.wolthers.com'])
})

test('QR: two different codes in one still are both found', async () => {
  const a = canvas(1600, 800, { png: await qr(SAFE_QR_URL, 260), x: 80, y: 80 })
  const both = PNG.sync.read(a)
  const second = PNG.sync.read(await qr('https://example.org/other', 260))
  PNG.bitblt(second, both, 0, 0, second.width, second.height, 1200, 400)
  assert.deepEqual(decodeQrCodes(PNG.sync.write(both)).sort(), ['https://example.org/other', 'https://www.wolthers.com'])
})

test('pdfToStills gives one PNG and its text per page', () => {
  const pages = pdfToStills(tinyPdf('Serra do Vale'), 2)
  assert.equal(pages.length, 1)
  assert.deepEqual([...pages[0].png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47])
  assert.match(pages[0].text, /Serra do Vale/)
  const size = PNG.sync.read(pages[0].png)
  assert.equal(size.width, 1190)
})

test('promote writes a passing still and records it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-film-scan-'))
  const realNamesPath = join(dir, 'real-names.json')
  writeFileSync(realNamesPath, JSON.stringify(realNames))
  const stillsDir = join(dir, 'stills')
  await promote('03-grading', { png: canvas(200, 100), text: 'Serra do Vale', expectQr: false }, { stillsDir, realNamesPath })
  assert.ok(existsSync(join(stillsDir, '03-grading.png')))
  const manifest = JSON.parse(readFileSync(join(stillsDir, 'manifest.json'), 'utf8'))
  assert.equal(manifest.length, 1)
  assert.equal(manifest[0].name, '03-grading')
  assert.match(manifest[0].sha256, /^[0-9a-f]{64}$/)
  await promote('03-grading', { png: canvas(220, 100), text: '', expectQr: false }, { stillsDir, realNamesPath })
  assert.equal(JSON.parse(readFileSync(join(stillsDir, 'manifest.json'), 'utf8')).length, 1)
  rmSync(dir, { recursive: true, force: true })
})

test('promote refuses a failing still and writes nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-film-scan-'))
  const realNamesPath = join(dir, 'real-names.json')
  writeFileSync(realNamesPath, JSON.stringify(realNames))
  const stillsDir = join(dir, 'stills')
  await assert.rejects(
    promote('06-verdict', { png: canvas(200, 100), text: 'Serra Alta Exportadora', expectQr: false }, { stillsDir, realNamesPath }),
    /06-verdict.*name/s,
  )
  assert.ok(!existsSync(stillsDir) || readdirSync(stillsDir).length === 0)
  rmSync(dir, { recursive: true, force: true })
})

test('promote refuses to run without the list of real names', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-film-scan-'))
  await assert.rejects(
    promote('x', { png: canvas(10, 10), text: '', expectQr: false }, { stillsDir: join(dir, 'stills'), realNamesPath: join(dir, 'missing.json') }),
    /real names/i,
  )
  rmSync(dir, { recursive: true, force: true })
})

/** A stills folder with one promoted still and its raw text, as the capture leaves them. */
async function promoted(names = realNames) {
  const dir = mkdtempSync(join(tmpdir(), 'demo-film-recheck-'))
  const opts = { stillsDir: join(dir, 'stills'), rawDir: join(dir, 'raw'), realNamesPath: join(dir, 'real-names.json'), allowPath: join(dir, 'allow.json') }
  writeFileSync(opts.realNamesPath, JSON.stringify(names))
  mkdirSync(opts.rawDir)
  writeFileSync(join(opts.rawDir, '03-grading.txt'), 'Serra do Vale')
  await promote('03-grading', { png: canvas(200, 100), text: 'Serra do Vale', expectQr: false }, opts)
  return { dir, opts }
}

test('recheck passes a still that is as it was when promoted', async () => {
  const { dir, opts } = await promoted()
  assert.deepEqual(recheckStills(opts), [])
  rmSync(dir, { recursive: true, force: true })
})

test('recheck fails a still that changed after it was checked', async () => {
  const { dir, opts } = await promoted()
  writeFileSync(join(opts.stillsDir, '03-grading.png'), canvas(201, 100))
  assert.deepEqual(recheckStills(opts), ['03-grading: changed since it was checked'])
  rmSync(dir, { recursive: true, force: true })
})

test('recheck fails a picture that never went through promote', async () => {
  const { dir, opts } = await promoted()
  writeFileSync(join(opts.stillsDir, 'stray.png'), canvas(10, 10))
  assert.deepEqual(recheckStills(opts), ['stray: not in the manifest'])
  rmSync(dir, { recursive: true, force: true })
})

test('recheck fails a still whose text holds a name that has since become real', async () => {
  const { dir, opts } = await promoted()
  writeFileSync(opts.realNamesPath, JSON.stringify([...realNames, 'Serra do Vale']))
  assert.deepEqual(recheckStills(opts), ['03-grading: name: serra do vale'])
  rmSync(dir, { recursive: true, force: true })
})

test('recheck fails a still whose text was not kept, or whose picture is gone', async () => {
  const { dir, opts } = await promoted()
  rmSync(join(opts.rawDir, '03-grading.txt'))
  assert.deepEqual(recheckStills(opts), ['03-grading: its text was not kept, it cannot be checked again'])
  rmSync(join(opts.stillsDir, '03-grading.png'))
  assert.deepEqual(recheckStills(opts), ['03-grading: the picture is missing'])
  rmSync(dir, { recursive: true, force: true })
})

test('real certificate numbers of every shape in the register fail', () => {
  const f = scanText('004417/26 ABCD-002208/26 000031-BR/26 PILAO-000045/26 r-br-031102/26', { realNames })
  assert.deepEqual(kinds(f), ['certificate', 'certificate', 'certificate', 'certificate', 'certificate'])
})

test('a real certificate number written the way an address or file name writes it fails', () => {
  assert.deepEqual(kinds(scanText('open /certificate/x/004417_26 or SAG-011895_26.pdf', { realNames })), ['certificate', 'certificate'])
})

test('a real contract number with a suffix fails', () => {
  const f = scanText('Contract 40112/26QC', { realNames })
  assert.deepEqual(kinds(f), ['contract'])
})

test('invented numbers of every shape pass', () => {
  assert.deepEqual(scanText('904417/26 ABCD-902208/26 900031-BR/26 90112/26QC R-BR-931102/26 /certificate/x/904417_26', { realNames }), [])
})
