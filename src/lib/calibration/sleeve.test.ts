import { describe, expect, it } from 'vitest'
import { applySleeveRead, cleanCrop, cleanProcess, cleanQuality, cleanScreen, normalizeSleeve, unshout } from './sleeve'
import { canonicalVariety } from './varieties'

describe('reading a sample sleeve', () => {
  it('spells varieties the way the list does', () => {
    expect(canonicalVariety('CATUAI AMARELO')).toBe('Yellow Catuaí')
    expect(canonicalVariety('bourbon vermelho')).toBe('Red Bourbon')
    expect(canonicalVariety('yellow catuai')).toBe('Yellow Catuaí')
    expect(canonicalVariety('Geisha')).toBe('Gesha')
    expect(canonicalVariety('IAPAR-59')).toBe('IAPAR 59')
    expect(canonicalVariety('Catuaí 144')).toBe('Catuaí 144')
  })

  it('maps Portuguese process, crop and screen words', () => {
    expect(cleanProcess('Cereja Descascado')).toBe('Pulped natural')
    expect(cleanProcess('C.D.')).toBe('Pulped natural')
    expect(cleanProcess('lavado')).toBe('Washed')
    expect(cleanProcess('Semi-lavado')).toBe('Semi-washed')
    expect(cleanProcess('anaerobic natural')).toBe('Anaerobic natural')
    expect(cleanCrop('Safra 2025/2026')).toBe('25/26')
    expect(cleanCrop('2025-26')).toBe('25/26')
    expect(cleanCrop('20/21')).toBe('20/21')
    expect(cleanScreen('Peneira 17/18')).toBe('17/18')
    expect(cleanScreen('P.17/18')).toBe('17/18')
    expect(cleanScreen('Pen. 16 acima')).toBe('16 up')
    expect(cleanScreen('PB')).toBe('PB')
  })

  it('lowers shouted names but leaves the rest alone', () => {
    expect(unshout('FAZENDA SANTA INÊS')).toBe('Fazenda Santa Inês')
    expect(unshout('SÍTIO DA SERRA DOS ALVES')).toBe('Sítio da Serra dos Alves')
    expect(unshout('Coop. Expocaccer')).toBe('Coop. Expocaccer')
    expect(unshout('NKG')).toBe('NKG')
  })

  it('cleans a model answer into lot fields', () => {
    const read = normalizeSleeve({
      name: '  Cerrado NY2 17/18 Fine Cup ',
      quality: 'NY2 17/18 SS FC',
      farm: 'FAZENDA SANTA INÊS',
      origin: 'Brasil',
      region: 'CERRADO MINEIRO',
      altitude: '1.100 - 1.250 m',
      process: 'Natural',
      crop_year: 'Safra 2025/2026',
      screen: 'Peneira 17/18',
      reference: 'RD-2231',
      varieties: ['Catuaí Amarelo', 'mundo novo', 'Catuai amarelo'],
      unsure: ['reference', 'varieties', 'producer', 'bogus'],
      text: 'FAZENDA SANTA INÊS\nRD-2231',
      producer: '',
      extra: 'dropped',
    })
    expect(read.fields).toEqual({
      name: 'Cerrado NY2 17/18 Fine Cup',
      quality: 'NY2 17/18 SS FC',
      farm: 'Fazenda Santa Inês',
      origin: 'Brazil',
      region: 'Cerrado Mineiro',
      altitude: '1100–1250',
      process: 'Natural',
      crop_year: '25/26',
      screen: '17/18',
      reference: 'RD-2231',
      variety: 'Yellow Catuaí, Mundo Novo',
    })
    // only fields that were filled, by their form names
    expect(read.unsure).toEqual(['reference', 'variety'])
    expect(read.text).toBe('FAZENDA SANTA INÊS\nRD-2231')
  })

  it('writes the quality the way the trade does, screen and all', () => {
    expect(cleanQuality('NY 2', '17/18', null)).toBe('NY2 17/18')
    expect(cleanQuality('NY2 SS FC', '17/18', null)).toBe('NY2 17/18 SS FC')
    expect(cleanQuality('ny 3/4 Rio', '16 up', null)).toBe('NY3/4 16 up Rio')
    expect(cleanQuality('NY2 17/18', '17/18', null)).toBe('NY2 17/18')
    expect(cleanQuality('Fine Cup', '17/18', null)).toBe('Fine Cup 17/18')
    expect(cleanQuality(null, '17/18', null)).toBeNull()
    expect(cleanQuality('NY2', null, 'Sundry')).toBe('Sundry NY2')
    expect(cleanQuality('Sundry NY2', null, 'Sundry')).toBe('Sundry NY2')
  })

  it('reads "Variety – Sundry NY 2" as a quality, not a variety', () => {
    // the label in the photo: "Variety – Sundry NY 2" over "Screen 17/18"
    // and Sundry is a natural preparation: filled, but marked for a look
    expect(normalizeSleeve({ name: 'Sundry NY2 17/18', quality: 'NY 2', screen: '17/18', varieties: ['Sundry'], text: '' })).toEqual({
      fields: { name: 'Sundry NY2 17/18', quality: 'Sundry NY2 17/18', screen: '17/18', process: 'Natural' },
      unsure: ['process'],
      text: null,
    })
    expect(normalizeSleeve({ screen: 'Screen 17/18', varieties: ['Sundry NY 2'] }).fields).toEqual({ quality: 'Sundry NY2 17/18', screen: '17/18', process: 'Natural' })
    // a process on the label wins
    expect(normalizeSleeve({ process: 'lavado', varieties: ['Sundry'] })).toMatchObject({ fields: { process: 'Washed' }, unsure: [] })
    expect(normalizeSleeve({ quality: 'NY2', varieties: ['Mixed', 'Mundo Novo'] }).fields).toEqual({ quality: 'Mixed NY2', variety: 'Mundo Novo' })
  })

  it('survives an empty or broken answer', () => {
    expect(normalizeSleeve(null)).toEqual({ fields: {}, unsure: [], text: null })
    expect(normalizeSleeve({ varieties: 'Mundo Novo / Acaia', name: 42 }).fields).toEqual({ variety: 'Mundo Novo, Acaiá' })
  })

  it('fills empty and photo-filled fields, never what staff typed', () => {
    const blank = {
      name: '', quality: null, farm: null, producer: null, origin: 'Brazil', region: null, altitude: null,
      process: null, crop_year: null, screen: null, exporter: null, reference: null, variety: null,
    }
    const first = applySleeveRead(blank, {}, { fields: { name: 'Lot A', origin: 'Colombia', reference: 'R1' }, unsure: ['reference'], text: null })
    expect(first.form).toMatchObject({ name: 'Lot A', origin: 'Brazil', reference: 'R1' })
    expect(first.marks).toEqual({ name: 'read', reference: 'unsure' })
    expect(first.filled).toEqual(['name', 'reference'])

    // a second photo can correct what the first one read
    const second = applySleeveRead(first.form, first.marks, { fields: { reference: 'R-1/25', farm: 'Fazenda X' }, unsure: [], text: null })
    expect(second.form).toMatchObject({ name: 'Lot A', reference: 'R-1/25', farm: 'Fazenda X' })
    expect(second.marks).toEqual({ name: 'read', reference: 'read', farm: 'read' })
  })
})
