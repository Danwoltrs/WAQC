import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSwapper, inventSerial, certificatePattern, contractPattern } from '../guard/swap.mjs'

const dict = {
  seed: 'test-seed',
  names: {
    'Serra Alta Exportadora Ltda': 'Serra do Vale Exportadora',
    'Serra Alta': 'Serra do Vale',
    'joao@serraalta.com.br': 'rui@serradovale.example',
  },
  reverse: { '91234/26': '41871/26' },
}
const s = createSwapper(dict)

test('inventSerial keeps the length and starts with 9', () => {
  assert.match(inventSerial('test-seed', '011895'), /^9\d{5}$/)
  assert.match(inventSerial('test-seed', '41871'), /^9\d{4}$/)
})

test('inventSerial leaves a serial that already starts with 9', () => {
  assert.equal(inventSerial('test-seed', '912345'), '912345')
})

test('certificate serial is invented, prefix and year kept', () => {
  const out = s.swapText('Cert SAG-011895/26 and R-SAG-011793/26 and BR-036991/26')
  assert.match(out, /^Cert SAG-9\d{5}\/26 and R-SAG-9\d{5}\/26 and BR-9\d{5}\/26$/)
})

test('contract number is invented and starts with 9', () => {
  assert.match(s.swapText('Contract 41871/26'), /^Contract 9\d{4}\/26$/)
})

test('the same real value always gives the same invented value', () => {
  assert.equal(s.swapText('SAG-011895/26'), s.swapText('SAG-011895/26'))
  assert.notEqual(s.swapText('SAG-011895/26'), s.swapText('SAG-011896/26'))
})

test('SAN stays byte-identical', () => {
  assert.equal(s.swapText('SAN-00700/26'), 'SAN-00700/26')
})

test('already invented values are left alone', () => {
  const once = s.swapText('SAG-011895/26 41871/26')
  assert.equal(s.swapText(once), once)
})

test('names: longest first, any case', () => {
  assert.equal(
    s.swapText('SERRA ALTA EXPORTADORA LTDA / Serra Alta'),
    'Serra do Vale Exportadora / Serra do Vale',
  )
})

test('a name is still swapped next to a letter whose lower case is longer', () => {
  // 'İ'.toLowerCase() is two code units; the text must not be passed through unswapped.
  assert.equal(s.swapText('İzmir / SERRA ALTA / İ'), 'İzmir / Serra do Vale / İ')
})

test('a name written with such a letter is swapped', () => {
  const t = createSwapper({ seed: 'x', names: { 'İpek Kahve': 'Alder Coffee' }, reverse: {} })
  assert.equal(t.swapText('from İPEK KAHVE today'), 'from Alder Coffee today')
})

test('names do not match inside other words', () => {
  assert.equal(s.swapText('Serra Altamira'), 'Serra Altamira')
})

test('swapJson walks values, keeps keys, uuids, tracking_number, nulls logos', () => {
  const out = s.swapJson({
    'Serra Alta': 1,
    id: '3f2b6c1e-8a4d-4b7e-9c11-0a1b2c3d4e5f',
    tracking_number: 'SAN-00700/26',
    client: { name: 'Serra Alta', logo_base64: 'data:image/png;base64,AAAA', n: 3, ok: true, none: null },
    list: ['joao@serraalta.com.br'],
  })
  assert.deepEqual(out, {
    'Serra Alta': 1,
    id: '3f2b6c1e-8a4d-4b7e-9c11-0a1b2c3d4e5f',
    tracking_number: 'SAN-00700/26',
    client: { name: 'Serra do Vale', logo_base64: null, n: 3, ok: true, none: null },
    list: ['rui@serradovale.example'],
  })
})

test('unswapText restores only the reverse entries', () => {
  assert.equal(
    s.unswapText('?contract_number=eq.91234%2F26&x=91234/26'),
    '?contract_number=eq.41871%2F26&x=41871/26',
  )
  assert.equal(s.unswapText('Serra do Vale 95555/26'), 'Serra do Vale 95555/26')
})

// The shapes below are the ones the live register holds (counted, not guessed).
test('certificate numbers with no prefix, a long prefix or a suffix are invented', () => {
  const out = s.swapText('004417/26, ABCD-002208/26, PILAO-000045/26, DK2-000123/26, 000031-BR/26, R-BR-031102/26, R-004420/26, CAFE-BR-000012/26')
  assert.match(out, /^9\d{5}\/26, ABCD-9\d{5}\/26, PILAO-9\d{5}\/26, DK2-9\d{5}\/26, 9\d{5}-BR\/26, R-BR-9\d{5}\/26, R-9\d{5}\/26, CAFE-BR-9\d{5}\/26$/)
})

test('a contract number with a suffix is invented, the suffix kept', () => {
  assert.match(s.swapText('40112/26QC and 41871/26A.2 and 41872/26 B'), /^9\d{4}\/26QC and 9\d{4}\/26A\.2 and 9\d{4}\/26 B$/)
})

test('dates, ICO marks and long numbers are not taken for certificates or contracts', () => {
  for (const text of ['15/12/2026', '12/2026', '002/1234/0567', '2026-12-15', '1234567/26', '123456/2026', '12345/2026', 'page 3/12']) {
    assert.equal(s.swapText(text), text)
  }
})

test('certificatePattern and contractPattern give a fresh pattern each time', () => {
  assert.notEqual(certificatePattern(), certificatePattern())
  assert.deepEqual([...'004417/26 x'.matchAll(certificatePattern())].map((m) => m[2]), ['004417'])
  assert.deepEqual([...'40112/26QC'.matchAll(contractPattern())].map((m) => m[1]), ['40112'])
})

test('photographs go the way logos do: the scan cannot read a face', () => {
  const out = s.swapJson({ photo_path: 'contacts/abc.jpg', avatar_url: 'https://x.example/a.png', logo_url: 'l.png', name: 'Serra Alta' })
  assert.deepEqual(out, { photo_path: null, avatar_url: null, logo_url: null, name: 'Serra do Vale' })
})
