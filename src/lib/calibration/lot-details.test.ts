import { describe, expect, it } from 'vitest'
import { formEnglish } from './i18n'
import { farmBesideName, formatAltitude, lotFactsLine } from './lot-facts'
import { cleanAltitude, sampleFieldPatch, sampleFields } from './sample-fields'
import { joinVarieties, splitVarieties } from './varieties'
import { missingLotDetails, withoutLotDetails } from './server'
import type { CalibrationSample } from './types'

const lot = (over: Partial<CalibrationSample> = {}): CalibrationSample => ({
  id: 's1', position: 1, flight: 1, name: 'Santa Inês Yellow Bourbon', farm: null, producer: null, origin: null, region: null, exporter: null, reference: null,
  variety: null, process: null, crop_year: null, altitude: null, screen: null, quality: null, notes: null, grading: null, ...over,
})

describe('lot details', () => {
  it('reads an altitude however it was typed', () => {
    expect(cleanAltitude('1.100 - 1.250 m')).toBe('1100–1250')
    expect(cleanAltitude('1250 to 1100 masl')).toBe('1100–1250')
    expect(cleanAltitude('1,050')).toBe('1050')
    expect(cleanAltitude('around the river')).toBe('around the river')
    expect(sampleFields({ name: 'A', altitude: '1100-1250' }).altitude).toBe('1100–1250')
    expect(sampleFieldPatch({ farm: '  Fazenda  Boa Vista ' })).toEqual({ farm: 'Fazenda Boa Vista' })
  })

  it('writes an altitude in the reader’s language', () => {
    expect(formatAltitude('en', '1100–1250')).toBe('1,100–1,250 masl')
    expect(formatAltitude('pt', '1100–1250')).toBe('1.100–1.250 m')
    expect(formatAltitude('en', 'around the river')).toBe('around the river')
  })

  it('keeps varieties as a list, once each', () => {
    expect(splitVarieties('Yellow Catuaí, Mundo Novo; yellow catuaí')).toEqual(['Yellow Catuaí', 'Mundo Novo'])
    expect(joinVarieties(['Gesha', ' Typica '])).toBe('Gesha, Typica')
    expect(joinVarieties([])).toBeNull()
  })

  it('names the farm only when the lot is not named after it', () => {
    expect(farmBesideName(lot({ farm: 'Santa Ines' }))).toBeNull()
    expect(farmBesideName(lot({ farm: 'Fazenda Primavera' }))).toBe('Fazenda Primavera')
    expect(lotFactsLine('en', lot({ origin: 'Brazil', region: 'Sul de Minas', farm: 'Fazenda Primavera', altitude: '1100', variety: 'Gesha', crop_year: '25/26' })))
      .toBe('Brazil, Sul de Minas · Fazenda Primavera · 1,100 masl · Gesha · 25/26')
  })

  it('puts everything written on a lot in its facts, the screen once', () => {
    const full = { origin: 'Brazil', region: 'Sul de Minas', farm: 'Fazenda Primavera', producer: 'Coop. Expocaccer', altitude: '1050', variety: 'Yellow Catuaí', process: 'Natural', crop_year: '25/26', exporter: 'Serra Alta', reference: 'RD-2231' }
    expect(lotFactsLine('en', lot({ ...full, screen: '17/18', quality: 'NY2 17/18 SS FC' })))
      .toBe('Brazil, Sul de Minas · Fazenda Primavera · Coop. Expocaccer · 1,050 masl · Yellow Catuaí · Natural · 25/26 · Serra Alta · NY2 17/18 SS FC · RD-2231')
    expect(lotFactsLine('en', lot({ ...full, screen: '16 up', quality: 'NY 2/3 SS' })))
      .toBe('Brazil, Sul de Minas · Fazenda Primavera · Coop. Expocaccer · 1,050 masl · Yellow Catuaí · Natural · 25/26 · 16 up · Serra Alta · NY 2/3 SS · RD-2231')
  })

  it('saves lots before the migration, unless that would drop a detail', () => {
    expect(missingLotDetails({ message: 'column calibration_samples.farm does not exist' })).toBe(true)
    expect(missingLotDetails({ message: "Could not find the 'altitude' column of 'calibration_samples' in the schema cache" })).toBe(true)
    expect(missingLotDetails({ message: 'duplicate key value' })).toBe(false)
    expect(withoutLotDetails([{ name: 'A', farm: null, producer: null, altitude: null }])).toEqual([{ name: 'A' }])
    expect(withoutLotDetails([{ name: 'A', farm: 'X' }])).toBeNull()
    expect(withoutLotDetails([{ name: 'A', farm: 'X' }], { lossy: true })).toEqual([{ name: 'A' }])
  })

  it('puts the English under an attribute only in Chinese and Japanese', () => {
    expect(formEnglish('ja', 'Fragrance/Aroma')).toBe('Fragrance/Aroma')
    expect(formEnglish('zh', 'Acidity')).toBe('Acidity')
    expect(formEnglish('pt', 'Acidity')).toBeNull()
    expect(formEnglish('en', 'Acidity')).toBeNull()
  })
})
