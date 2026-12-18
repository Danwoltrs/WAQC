/**
 * Coffee varieties to pick from for a lot, Brazil's first. A lot can have
 * several ("Yellow Catuaí, Mundo Novo"); they are kept in its `variety` text,
 * comma separated, and any variety not listed can be typed in.
 */
export const VARIETIES: readonly string[] = [
  // Brazil
  'Yellow Catuaí', 'Red Catuaí', 'Mundo Novo', 'Yellow Bourbon', 'Red Bourbon', 'Catucaí', 'Acaiá', 'Topázio',
  'Arara', 'Obatã', 'Icatu', 'Tupi', 'Paraíso', 'Rubi', 'IAPAR 59', 'Catiguá', 'Aranãs', 'Sabiá',
  // elsewhere
  'Caturra', 'Typica', 'Bourbon', 'Gesha', 'SL28', 'SL34', 'Pacamara', 'Pacas', 'Maragogipe', 'Villa Sarchi',
  'Castillo', 'Colombia', 'Catimor', 'Sarchimor', 'Ruiru 11', 'Batian', 'Java', 'Sidra', 'Laurina',
  'Ethiopian landrace', '74110', '74112',
  // canephora
  'Conilon', 'Robusta',
]

/** The varieties in a lot's `variety` text, as written. */
export function splitVarieties(text: string | null | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of (text ?? '').split(/[,;/]|\s+\+\s+/)) {
    const v = part.replace(/\s+/g, ' ').trim()
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase())
      out.push(v)
    }
  }
  return out
}

/** Back into the `variety` text; null when none. */
export function joinVarieties(list: readonly string[]): string | null {
  return splitVarieties(list.join(', ')).join(', ') || null
}
