import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROLES, ROLE_SHORT, OTHER_SHIPPERS, inventCompany, inventPerson, inventEmail, inventAddress, scramble } from '../dictionary/pool.mjs'
import { buildDictionary, nineSerials } from '../dictionary/build-dictionary.mjs'
import { createSwapper } from '../guard/swap.mjs'

const seed = 'test-seed'
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function input(over = {}) {
  return {
    seed,
    companies: [
      { id: 'c1', name: 'Real Buyer Inc', fantasy_name: 'RealBuy', city: 'Santos', address: 'Rua Verdadeira 100', cnpj: '12.345.678/0001-90', is_qc_client: true },
      { id: 'c2', name: 'Real Shipper Exportadora Ltda', fantasy_name: 'RealShip' },
      { id: 'c3', name: 'Some Other Trader SA', fantasy_name: null, email: 'office@othertrader.com', phone: '+55 13 3219-0000' },
      { id: 'c4', name: 'Wolthers & Associates', fantasy_name: 'Wolthers' },
      { id: 'c5', name: 'Another Shipper Cafés', fantasy_name: 'AnotherShip' },
    ],
    contacts: [{ id: 'p1', name: 'Maria Verdadeira', email: 'maria@realbuyer.com', phone: '+1 212 555 0100', company_id: 'c1' }],
    profiles: [
      { id: 'u1', full_name: 'Carlos Cupper', email: 'carlos@wolthers.com' },
      { id: 'u2', first_name: 'Joana', last_name: 'Provadora', email: 'joana@wolthers.com' },
    ],
    lotRows: [{
      id: uuid(1), tracking_number: 'SAN-00700/26', container_nr: 'MSKU1234567', ico_number: '002/1234/0567',
      exporter_sample_number: 'RS-4471', importer_contract_nr: 'P018870', certificate_number: 'SAG-011895/26',
      contract_number: '41871/26', lot_number: 'L7', bag_count: 320, notes: 'free text stays',
    }],
    roles: { buyer: 'c1', importer: 'c3', shipper: 'c2', producer: null, otherShippers: ['c5'] },
    intakeContract: '41871/26',
    ...over,
  }
}

test('pool: an invented company is stable and comes from a large space', () => {
  assert.equal(inventCompany(seed, 'x1'), inventCompany(seed, 'x1'))
  const many = new Set(Array.from({ length: 2000 }, (_, i) => inventCompany(seed, `id-${i}`)))
  assert.ok(many.size > 1700, `only ${many.size} distinct of 2000`)
})

test('pool: an invented person has a name and initials', () => {
  const p = inventPerson(seed, 'u1')
  assert.match(p.name, /^\p{Lu}\p{L}+ \p{Lu}[\p{L}' -]+$/u)
  assert.match(p.initials, /^\p{Lu}{2}$/u)
  assert.deepEqual(inventPerson(seed, 'u1'), p)
})

test('pool: invented emails end in .example, Wolthers staff keep wolthers.com', () => {
  assert.equal(inventEmail('Rui Almeida', 'Serra do Vale Exportadora'), 'rui.almeida@serradovale.example')
  assert.equal(inventEmail('Ana Prado', 'Wolthers'), 'ana@wolthers.com')
  assert.match(inventEmail('Zoë Ångström', 'Alder & Finch Coffee Roasters'), /^zoe\.angstrom@alderfinch\.example$/)
})

test('pool: an invented address is stable', () => {
  assert.equal(inventAddress(seed, 'c1'), inventAddress(seed, 'c1'))
  assert.match(inventAddress(seed, 'c1'), /\d/)
})

test('pool: scramble keeps the format and changes the value', () => {
  assert.match(scramble(seed, 'MSKU1234567'), /^[A-Z]{4}\d{7}$/)
  assert.match(scramble(seed, '002/1234/0567'), /^\d{3}\/\d{4}\/\d{4}$/)
  assert.match(scramble(seed, 'rs-4471 b'), /^[a-z]{2}-\d{4} [a-z]$/)
  assert.notEqual(scramble(seed, 'MSKU1234567'), 'MSKU1234567')
  assert.equal(scramble(seed, 'MSKU1234567'), scramble(seed, 'MSKU1234567'))
})

test('role companies get the fixed names: legal name long, fantasy name short', () => {
  const { dict } = buildDictionary(input())
  assert.equal(dict.names['Real Buyer Inc'], ROLES.buyer)
  assert.equal(dict.names['RealBuy'], ROLE_SHORT.buyer)
  assert.equal(dict.names['Real Shipper Exportadora Ltda'], ROLES.shipper)
  assert.equal(dict.names['RealShip'], ROLE_SHORT.shipper)
  assert.equal(dict.names['Some Other Trader SA'], ROLES.importer)
  assert.equal(dict.names['Another Shipper Cafés'], OTHER_SHIPPERS[0])
  assert.equal(dict.names['AnotherShip'], OTHER_SHIPPERS[0])
})

test('every other company gets a distinct invented name, never a real one', () => {
  const companies = Array.from({ length: 500 }, (_, i) => ({ id: `n${i}`, name: `Genuine Company ${i} Ltda`, fantasy_name: null }))
  // One real company happens to carry a name the pool would generate.
  const clash = inventCompany(seed, 'n7')
  companies.push({ id: 'clash', name: clash, fantasy_name: null })
  const { dict } = buildDictionary(input({ companies, roles: { buyer: null, importer: null, shipper: null, producer: null, otherShippers: [] } }))
  const invented = companies.slice(0, 500).map((c) => dict.names[c.name])
  assert.equal(new Set(invented).size, 500)
  const real = new Set(companies.map((c) => c.name))
  for (const name of [...invented, dict.names[clash]]) assert.ok(!real.has(name), `${name} is a real company`)
})

test('Wolthers itself is not renamed and is not a forbidden name', () => {
  const { dict, realNames } = buildDictionary(input())
  assert.equal(dict.names['Wolthers & Associates'], undefined)
  assert.equal(dict.names['Wolthers'], undefined)
  assert.ok(!realNames.includes('Wolthers'))
})

test('people, emails and phones are covered', () => {
  const { dict } = buildDictionary(input())
  assert.match(dict.names['Maria Verdadeira'], /^\p{Lu}\p{L}+ \p{Lu}/u)
  assert.match(dict.names['maria@realbuyer.com'], /@alderfinch\.example$/)
  assert.match(dict.names['+1 212 555 0100'], /^\+\d \d{3} \d{3} \d{4}$/)
  assert.notEqual(dict.names['+1 212 555 0100'], '+1 212 555 0100')
  assert.match(dict.names['office@othertrader.com'], /@kestrelbay\.example$/)
})

test('staff keep the wolthers.com domain under an invented name', () => {
  const { dict } = buildDictionary(input())
  const carlos = dict.names['Carlos Cupper']
  assert.ok(carlos && carlos !== 'Carlos Cupper')
  assert.equal(dict.names['carlos@wolthers.com'], `${carlos.split(' ')[0].toLowerCase()}@wolthers.com`)
})

test('separate first and last name columns map to the same invented person', () => {
  const { dict } = buildDictionary(input())
  const first = dict.names['Joana']
  const last = dict.names['Provadora']
  assert.ok(first && last)
  assert.equal(dict.names['joana@wolthers.com'], `${first.toLowerCase()}@wolthers.com`)
})

test('address and tax columns are covered, the city is left alone', () => {
  const { dict } = buildDictionary(input())
  assert.ok(dict.names['Rua Verdadeira 100'])
  assert.match(dict.names['12.345.678/0001-90'], /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/)
  assert.equal(dict.names['Santos'], undefined)
})

test('lot reference columns are scrambled, format kept', () => {
  const { dict } = buildDictionary(input())
  assert.match(dict.names['MSKU1234567'], /^[A-Z]{4}\d{7}$/)
  assert.notEqual(dict.names['MSKU1234567'], 'MSKU1234567')
  assert.match(dict.names['002/1234/0567'], /^\d{3}\/\d{4}\/\d{4}$/)
  assert.ok(dict.names['RS-4471'])
  assert.ok(dict.names['P018870'])
})

test('keys, patterned numbers and short or free values never enter the dictionary', () => {
  const { dict } = buildDictionary(input())
  for (const never of ['SAN-00700/26', uuid(1), 'SAG-011895/26', '41871/26', 'L7', 'free text stays', '320']) {
    assert.equal(dict.names[never], undefined, never)
  }
})

test('the intake contract has a reverse entry that undoes the swap', () => {
  const { dict } = buildDictionary(input())
  const swapper = createSwapper(dict)
  const invented = swapper.swapText('41871/26')
  assert.match(invented, /^9\d{4}\/26$/)
  assert.equal(dict.reverse[invented], '41871/26')
  assert.equal(swapper.unswapText(`eq.${invented}`), 'eq.41871/26')
})

test('realNames lists every real key, for the scan', () => {
  const { dict, realNames } = buildDictionary(input())
  assert.deepEqual([...realNames].sort(), Object.keys(dict.names).sort())
  assert.ok(realNames.includes('Real Buyer Inc'))
  assert.ok(realNames.includes('MSKU1234567'))
})

test('the dictionary rewrites a row end to end', () => {
  const { dict } = buildDictionary(input())
  const out = createSwapper(dict).swapJson({
    client: { name: 'Real Buyer Inc', fantasy_name: 'RealBuy' }, contact: 'Maria Verdadeira <maria@realbuyer.com>',
    container_nr: 'MSKU1234567', certificate_number: 'SAG-011895/26', tracking_number: 'SAN-00700/26',
  })
  assert.equal(out.client.name, ROLES.buyer)
  assert.equal(out.client.fantasy_name, ROLE_SHORT.buyer)
  assert.doesNotMatch(out.contact, /Maria|realbuyer/)
  assert.match(out.certificate_number, /^SAG-9\d{5}\/26$/)
  assert.equal(out.tracking_number, 'SAN-00700/26')
})

test('a company known only by a place or by the trade itself is not renamed', () => {
  const { dict } = buildDictionary(input({ companies: [{ id: 'c9', name: 'Santos', fantasy_name: 'Coffee' }], roles: {} }))
  assert.equal(dict.names.Santos, undefined)
  assert.equal(dict.names.Coffee, undefined)
})

test('an invented value never contains a real name, so a clean still passes the scan', async () => {
  const { scanText } = await import('../scan/leak-scan.mjs')
  // Real people who happen to carry names from the invented pool.
  const firsts = new Set()
  const lasts = new Set()
  for (let i = 0; i < 600; i++) {
    const p = inventPerson(seed, `sample${i}`)
    firsts.add(p.name.split(' ')[0])
    lasts.add(p.name.split(' ').slice(1).join(' '))
  }
  const realFirsts = [...firsts].filter((n) => n.length >= 4).slice(0, 12)
  const realLasts = [...lasts].slice(0, 12)
  const contacts = []
  for (let i = 0; i < 200; i++) {
    contacts.push({ id: `r${i}`, first_name: realFirsts[i % 12], last_name: realLasts[(i * 5) % 12], email: `someone${i}@realfirm${i}.com`, company_id: 'c2' })
  }
  const companies = [...input().companies]
  for (let i = 0; i < 200; i++) companies.push({ id: `g${i}`, name: inventCompany(seed, `g${i + 1}`) })
  const { dict, realNames } = buildDictionary(input({ contacts, companies }))
  const invented = [...new Set(Object.values(dict.names))].join('\n')
  assert.deepEqual(scanText(invented, { realNames }).filter((f) => f.kind === 'name'), [])
})

test("a real first name that is also a word of the film's own names is swapped but not scanned for", () => {
  const profiles = [{ id: 'u9', first_name: 'Clara', last_name: 'Verdadeira', email: 'clara@wolthers.com' }]
  const { dict, realNames, shared } = buildDictionary(input({ profiles }))
  assert.ok(ROLES.producer.includes('Clara'))
  assert.ok(dict.names.Clara)
  assert.ok(!realNames.includes('Clara'))
  assert.ok(realNames.includes('Verdadeira'))
  assert.deepEqual(shared, ['Clara'])
})

test("a real company whose whole name sits inside one of the film's own names stops the build", () => {
  assert.throws(
    () => buildDictionary(input({ companies: [{ id: 'c9', name: 'Kestrel Bay' }], roles: {} })),
    /rename it in pool\.mjs/,
  )
})

test('a company with a short trade name is renamed and scanned for', () => {
  const { dict, realNames } = buildDictionary(input({ companies: [{ id: 'c9', name: 'OFI Brasil Ltda', fantasy_name: 'OFI' }], roles: {} }))
  assert.ok(dict.names.OFI)
  assert.equal(dict.names.OFI, dict.names['OFI Brasil Ltda'])
  assert.ok(realNames.includes('OFI'))
})

test('a lone first name under four letters is left alone, the rest of the person is not', () => {
  const { dict } = buildDictionary(input({ profiles: [{ id: 'u9', first_name: 'Ana', last_name: 'Verdadeira', full_name: 'Ana Verdadeira' }] }))
  assert.equal(dict.names.Ana, undefined)
  assert.ok(dict.names.Verdadeira)
  assert.ok(dict.names['Ana Verdadeira'])
})

test('name columns on lot rows are replaced when they are listed', () => {
  const lotRows = [{ id: uuid(2), farm_name: 'Fazenda Verdadeira', quality_name: 'Santos NY 2/3 17/18', buyer_decision: 'approved' }]
  const { dict, realNames } = buildDictionary(input({ lotRows, lotNameColumns: ['farm_name'] }))
  assert.ok(dict.names['Fazenda Verdadeira'])
  assert.ok(realNames.includes('Fazenda Verdadeira'))
  assert.equal(dict.names['Santos NY 2/3 17/18'], undefined)
  assert.equal(dict.names.approved, undefined)
})

test('the string columns the builder did not use are listed by name, for review', () => {
  const { skippedColumns } = buildDictionary(input())
  assert.ok(skippedColumns.includes('companies.city'))
  assert.ok(skippedColumns.includes('lots.notes'))
  assert.ok(!skippedColumns.includes('companies.name'))
  assert.ok(!skippedColumns.includes('lots.container_nr'))
  assert.ok(!skippedColumns.includes('lots.tracking_number'))
})

test('a plain short number or a plain word in a reference column is left alone', () => {
  // As whole-word keys these would rewrite years, counts and ordinary words everywhere.
  const lotRows = [{ id: uuid(3), exporter_sample_number: '2026', ico_number: '4471', marks: 'ARABICA', container_nr: '1234567', seal_number: 'AB 77120' }]
  const companies = [{ id: 'c9', name: 'Genuine Trader Ltda', zip: '11010', phone: '+55 13 3219-0000' }]
  const { dict } = buildDictionary(input({ lotRows, companies, roles: {} }))
  for (const never of ['2026', '4471', 'ARABICA', '11010']) assert.equal(dict.names[never], undefined, never)
  for (const always of ['1234567', 'AB 77120', '+55 13 3219-0000']) assert.ok(dict.names[always], always)
})

test('words named as not being identities are left alone', () => {
  const profiles = [{ id: 'u9', first_name: 'Mark', last_name: 'Verdadeiro' }]
  const { dict } = buildDictionary(input({ profiles, notIdentities: ['mark'] }))
  assert.equal(dict.names.Mark, undefined)
  assert.ok(dict.names.Verdadeiro)
})

test('the columns the builder used are listed by name too', () => {
  const { usedColumns } = buildDictionary(input())
  assert.ok(usedColumns.includes('lots.container_nr'))
  assert.ok(usedColumns.includes('companies.fantasy_name'))
  assert.ok(!usedColumns.includes('lots.notes'))
})

test('find-lots: certificate addresses follow the app\'s own slug rules', async () => {
  const { certificatePaths } = await import('../dictionary/find-lots.mjs')
  assert.deepEqual(certificatePaths('R-SAG-011793/26', "Café D'Ávila & Co."), {
    page: '/certificate/cafe-d-avila-co/R-SAG-011793_26',
    pdf: '/api/certificate/R-SAG-011793_26/pdf?buyer=cafe-d-avila-co',
  })
})

test('find-lots: cuppers are counted per lot and session, commodity and CVA apart', async () => {
  const { countCuppers } = await import('../dictionary/find-lots.mjs')
  const by = countCuppers([
    { sample_id: 's1', session_id: 'a', cupper_id: 'u1', protocol: null },
    { sample_id: 's1', session_id: 'a', cupper_id: 'u2', protocol: null },
    { sample_id: 's1', session_id: 'a', cupper_id: 'u2', protocol: null },
    { sample_id: 's1', session_id: 'a', cupper_id: 'u3', protocol: 'cva' },
    { sample_id: 's1', session_id: null, cupper_id: 'u4', protocol: null },
  ])
  assert.equal(by.get('s1|a').commodity.size, 2)
  assert.equal(by.get('s1|a').cva.size, 1)
  assert.equal(by.size, 1)
})

test('a certificate number the patterns do not cover gets its own entry', () => {
  const { dict, realNames } = buildDictionary(input({ lotRows: [{ id: uuid(7), certificate_number: '1234/25' }, { id: uuid(8), contract_number: 'ABCDEF-2041' }] }))
  assert.match(dict.names['1234/25'], /^\d{4}\/\d{2}$/)
  assert.notEqual(dict.names['1234/25'], '1234/25')
  assert.ok(dict.names['ABCDEF-2041'])
  assert.ok(realNames.includes('1234/25'))
})

test('numbers the patterns cover are left to them, whatever their shape', () => {
  const { dict } = buildDictionary(input({ lotRows: [{ id: uuid(7), certificate_number: '004417/26', contract_number: '40112/26QC', other_number: 'ABCD-002208/26', seller_reference: '000031-BR/26' }] }))
  for (const v of ['004417/26', '40112/26QC', 'ABCD-002208/26', '000031-BR/26']) assert.equal(dict.names[v], undefined, v)
})

// Found on the first live build, from the printed column review.
test('a state registration and a Fairtrade id are replaced like a tax id', () => {
  const { dict } = buildDictionary(input({ companies: [{ id: 'c9', name: 'Some Coop Ltda', document_ie: '123.456.789.110', flo_id: 'FLO 28841' }] }))
  assert.match(dict.names['123.456.789.110'], /^\d{3}\.\d{3}\.\d{3}\.\d{3}$/)
  assert.notEqual(dict.names['123.456.789.110'], '123.456.789.110')
  assert.ok(dict.names['FLO 28841'])
})

test('a setting stored in a column named after email is not an identity', () => {
  const { dict, usedColumns } = buildDictionary(input({ contacts: [{ id: 'p7', name: 'Maria Verdadeira', email: 'maria@realbuyer.com', portal_email_policy: 'weekly_digest' }] }))
  assert.equal(dict.names.weekly_digest, undefined)
  assert.ok(!usedColumns.includes('contacts.portal_email_policy'))
  assert.ok(dict.names['maria@realbuyer.com'])
})

test('a container size is not a reference', () => {
  const { dict } = buildDictionary(input({ lotRows: [{ id: uuid(7), container_size: '40HC', container_nr: 'MSKU1234567' }] }))
  assert.equal(dict.names['40HC'], undefined)
  assert.ok(dict.names.MSKU1234567)
})

test('a short number pair is a screen size or a ratio, not a reference', () => {
  const { dict } = buildDictionary(input({ lotRows: [{ id: uuid(7), seller_contract_nr: '14/16', buyer_contract_nr: '17/18', exporter_contract_nr: '027/26', shipper_contract_nr: 'RS-41' }] }))
  assert.equal(dict.names['14/16'], undefined)
  assert.equal(dict.names['17/18'], undefined)
  assert.ok(dict.names['027/26'])
  assert.ok(dict.names['RS-41'] === undefined) // four characters: identifies nothing
})

test('the free-range count reads every text of every row', () => {
  assert.deepEqual(nineSerials([{ a: 'SAG-912345/26', b: 'x 91234/26QC y', c: 912345, tracking_number: 'SAN-91234/26' }, { d: '904417/26 and R-BR-900001/26', e: 'SAG-011895/26 41871/26' }]), { certificates: 3, contracts: 1 })
  assert.deepEqual(nineSerials([{ a: 'SAG-011895/26', b: '41871/26', c: '12/2026' }]), { certificates: 0, contracts: 0 })
})

test("what stands on Wolthers' own record is never replaced, even when another company shares it", () => {
  const { dict, realNames } = buildDictionary(input({ companies: [
    { id: 'c4', name: 'Wolthers & Associates', fantasy_name: 'Wolthers', street: 'Rua XV de Novembro', zip_code: '11010-150', phone: '+55 13 3213-9000' },
    { id: 'c8', name: 'Neighbour Corretora Ltda', street: 'Rua XV de Novembro,', zip_code: '11010-150', phone: '+55 13 3213-9000', address: 'Rua XV de Novembro, 200' },
  ] }))
  for (const own of ['Rua XV de Novembro,', 'Rua XV de Novembro', '11010-150', '+55 13 3213-9000']) {
    assert.equal(dict.names[own], undefined, own)
    assert.ok(!realNames.includes(own), own)
  }
  assert.ok(dict.names['Neighbour Corretora Ltda'])
  assert.ok(dict.names['Rua XV de Novembro, 200'])
})
