import { createHmac } from 'node:crypto'

// The invented world. Every company and person the film shows comes from here.
// Each role name and shipper name was checked by web search against real coffee
// businesses (see the README); re-check any name you add.

/** The four parties the story follows. */
export const ROLES = {
  buyer: 'Alder & Finch Coffee Roasters',
  importer: 'Kestrel Bay Trading',
  shipper: 'Serra do Vale Exportadora',
  producer: 'Fazenda Pedra Clara',
}

/**
 * The short (fantasy) names of the same four, where the system shows one.
 * The app labels companies by fantasy name wherever it has it.
 */
export const ROLE_SHORT = {
  buyer: 'Alder & Finch',
  importer: 'Kestrel Bay',
  shipper: 'Serra do Vale',
  producer: 'Pedra Clara',
}

/** A second importer, so charts and flows have more than one branch. */
export const SECOND_IMPORTER = 'Harrow & Lyle Imports'

/** The other shippers that appear in reports and ratings. */
export const OTHER_SHIPPERS = [
  'Exportadora Rio das Garças',
  'Cafés Monte Alvor',
  'Cooperativa Vale do Ipê',
  'Terra Roxa do Sul Comércio de Café',
  'Exportadora Campo Sereno',
  'Morro Dourado Coffee',
  'Exportadora Sete Colinas',
  'Ribeirão Claro Cafés',
  'Exportadora Santa Vitória do Cerrado',
  'Cafés Porto Sabiá',
  'Cooperativa Alto Jequitibá',
  'Exportadora Lagoa Serena',
]

// ---------------------------------------------------------------------------
// Everything below invents a value from a seed and an id: the same id always
// gives the same value, and nothing here reads real data.


/** @param {string} seed @param {string} id */
function bytes(seed, id) {
  return createHmac('sha256', seed).update(String(id)).digest()
}

const PLACE = ['Alto', 'Bela', 'Boa', 'Campo', 'Monte', 'Pedra', 'Ponte', 'Porto', 'Rio', 'Santa', 'Serra', 'Vale', 'Vila', 'Lagoa', 'Morro', 'Nova', 'Ouro', 'Prata', 'Terra', 'Barra', 'Canto', 'Casa', 'Cedro', 'Costa', 'Fonte', 'Jardim', 'Colina', 'Ribeira', 'Chapada', 'Estrela']
const QUALITY = ['Verde', 'Azul', 'Branca', 'Clara', 'Serena', 'Formosa', 'do Sul', 'do Norte', 'da Mata', 'das Flores', 'dos Ipês', 'do Cedro', 'das Águas', 'do Sol', 'da Lua', 'Florida', 'das Pedras', 'do Lago', 'da Ponte', 'Dourada', 'do Leste', 'do Oeste', 'das Araras', 'dos Pinhais', 'da Neblina', 'do Sabiá', 'das Palmeiras', 'do Horizonte', 'da Aurora', 'dos Ventos']
const KIND = [(n) => `Exportadora ${n}`, (n) => `Cafés ${n}`, (n) => `Cooperativa ${n}`, (n) => `${n} Coffee`, (n) => `${n} Trading`, (n) => `${n} Comércio de Café`, (n) => `Armazéns ${n}`, (n) => `${n} Imports`, (n) => `${n} Roasters`, (n) => `Agrícola ${n}`]

/** One of 9,000 invented company names. @param {string} seed @param {string} id */
export function inventCompany(seed, id) {
  const b = bytes(seed, `company:${id}`)
  const place = PLACE[b.readUInt16BE(0) % PLACE.length]
  const quality = QUALITY[b.readUInt16BE(2) % QUALITY.length]
  return KIND[b.readUInt16BE(4) % KIND.length](`${place} ${quality}`)
}

const FIRST = ['Ana', 'Rui', 'Clara', 'Tomas', 'Elena', 'Marco', 'Sofia', 'Hugo', 'Laura', 'Bruno', 'Nora', 'Felix', 'Irene', 'Oscar', 'Marta', 'Simon', 'Alice', 'Diego', 'Helena', 'Victor', 'Carla', 'Lucas', 'Emma', 'Mateo', 'Julia', 'Andre', 'Olivia', 'Samuel', 'Lia', 'Erik', 'Vera', 'Paulo', 'Ines', 'Jonas', 'Rita', 'Caio', 'Nina', 'Otto', 'Luisa', 'Theo',
  // Names under four letters are never dictionary keys, so these stay free however many real people the lists hold.
  'Eva', 'Ivo', 'Leo', 'Max', 'Sam', 'Tom', 'Zoe', 'Mia', 'Kai', 'Ben', 'Gil', 'Ada', 'Ida', 'Jan']
const LAST = ['Almeida', 'Prado', 'Linden', 'Moraes', 'Hartwell', 'Sorensen', 'Vidal', 'Castell', 'Brandt', 'Nogueira', 'Ferrand', 'Aldana', 'Whitlow', 'Mendoza', 'Rocha', 'Lindqvist', 'Barros', 'Okafor', 'Teixeira', 'Marlowe', 'Duarte', 'Hollis', 'Paiva', 'Ashby', 'Quintana', 'Renner', 'Salgado', 'Thorne', 'Valente', 'Winter', 'Abreu', 'Calloway', 'Esteves', 'Fontana', 'Garrido', 'Ibarra', 'Keller', 'Lacerda', 'Monteiro', 'Novak', 'Ellory', 'Tavish', 'Corwin', 'Vasco', 'Ardley', 'Brisco', 'Calder', 'Delmar', 'Everard', 'Fenwick']

/** @param {string} seed @param {string} id */
export function inventPerson(seed, id) {
  const b = bytes(seed, `person:${id}`)
  const first = FIRST[b.readUInt16BE(0) % FIRST.length]
  const last = LAST[b.readUInt16BE(2) % LAST.length]
  return { name: `${first} ${last}`, first, last, initials: first[0] + last[0] }
}

const GENERIC = new Set(['exportadora', 'cafes', 'cafe', 'coffee', 'cooperativa', 'trading', 'comercio', 'de', 'do', 'da', 'dos', 'das', 'armazens', 'imports', 'roasters', 'agricola', 'fazenda', 'ltda', 'sa', 'inc', 'the'])
const ascii = (text) => text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()

/** "Serra do Vale Exportadora" -> "serradovale". @param {string} company */
export function companySlug(company) {
  const words = ascii(company).split(/[^a-z0-9]+/).filter(Boolean)
  const kept = words.filter((w, i) => !GENERIC.has(w) || (['de', 'do', 'da', 'dos', 'das'].includes(w) && i > 0 && i < words.length - 1 && !GENERIC.has(words[i + 1])))
  return (kept.length ? kept : words).join('') || 'company'
}

/**
 * An invented address for a person. Wolthers staff keep the real domain under
 * an invented first name; everyone else gets a domain that cannot exist.
 * @param {string} personName @param {string} companyName
 */
export function inventEmail(personName, companyName) {
  const parts = ascii(personName).split(/[^a-z0-9]+/).filter(Boolean)
  if (/^wolthers\b/i.test(companyName)) return `${parts[0] ?? 'lab'}@wolthers.com`
  return `${parts.join('.') || 'contact'}@${companySlug(companyName)}.example`
}

const STREET = ['Rua das Acácias', 'Avenida Beira-Mar', 'Rua do Comércio', 'Praça da Matriz', 'Rua Sete Colinas', 'Avenida das Palmeiras', 'Rua do Porto', 'Alameda dos Ipês', 'Harbour Road', 'Mill Lane', 'Quay Street', 'Orchard Way']

/** @param {string} seed @param {string} id */
export function inventAddress(seed, id) {
  const b = bytes(seed, `address:${id}`)
  return `${STREET[b.readUInt16BE(0) % STREET.length]}, ${100 + (b.readUInt16BE(2) % 1900)}`
}

/**
 * A different value of exactly the same shape: digits become digits, letters
 * become letters of the same case, everything else stays where it is.
 * @param {string} seed @param {string} value
 */
export function scramble(seed, value) {
  const b = bytes(seed, `scramble:${value}`)
  let out = ''
  let i = 0
  for (const ch of value) {
    const k = b[i++ % b.length]
    if (ch >= '0' && ch <= '9') out += String((Number(ch) + 1 + (k % 9)) % 10)
    else if (ch >= 'A' && ch <= 'Z') out += String.fromCharCode(65 + ((ch.charCodeAt(0) - 65 + 1 + (k % 25)) % 26))
    else if (ch >= 'a' && ch <= 'z') out += String.fromCharCode(97 + ((ch.charCodeAt(0) - 97 + 1 + (k % 25)) % 26))
    else out += ch
  }
  return out
}
