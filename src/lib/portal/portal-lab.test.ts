import { describe, expect, it } from 'vitest'
import { portalLabLabel } from './portal-lab'

describe('portalLabLabel', () => {
  it('names the lab by its city, never by the legal company name', () => {
    expect(portalLabLabel({ name: 'WOLTHERS & ASSOCIATES CORRETORA DE MERCADORIAS LTDA', city: 'Santos' })).toBe('W&A Santos')
    expect(portalLabLabel({ name: 'Colombia', city: ' Buenaventura ' })).toBe('W&A Buenaventura')
  })

  it('drops "City" from Guatemala City', () => {
    expect(portalLabLabel({ name: 'Guatemala', city: 'Guatemala City' })).toBe('W&A Guatemala')
  })

  it('falls back to the lab name without a city, and to null without either', () => {
    expect(portalLabLabel({ name: 'Colombia', city: null })).toBe('Colombia')
    expect(portalLabLabel({ name: ' ', city: ' ' })).toBeNull()
    expect(portalLabLabel(null)).toBeNull()
  })
})
