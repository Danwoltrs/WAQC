import { describe, it, expect } from 'vitest'
import { cardQrLink, parseCardQr, isLotId } from './card-qr'

const LOT = '0f8a2c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b'
const TPL = '11111111-2222-4333-8444-555555555555'

describe('card QR', () => {
  it('builds the link from the origin, without a double slash', () => {
    expect(cardQrLink(LOT, 'https://qc.wolthers.com')).toBe(`https://qc.wolthers.com/cupping?lot=${LOT}`)
    expect(cardQrLink(LOT, 'https://qc.wolthers.com/')).toBe(`https://qc.wolthers.com/cupping?lot=${LOT}`)
  })
  it('reads the new link, from any host', () => {
    expect(parseCardQr(`https://preview.example.app/cupping?lot=${LOT}`)).toEqual({ sample_id: LOT })
    expect(parseCardQr(`https://preview.example.app/cupping/?lot=${LOT}`)).toEqual({ sample_id: LOT })
  })
  it('rejects a link to another page or without a lot uuid', () => {
    expect(parseCardQr(`https://qc.wolthers.com/samples?lot=${LOT}`)).toBeNull()
    expect(parseCardQr('https://qc.wolthers.com/cupping?lot=nope')).toBeNull()
  })
  it('keeps reading old cards: WAQC:sample::template', () => {
    expect(parseCardQr(`WAQC:${LOT}::${TPL}`)).toEqual({ sample_id: LOT, template_id: TPL })
  })
  it('keeps reading old cards: WAQC:sample:x (no template)', () => {
    expect(parseCardQr(`WAQC:${LOT}:x`)).toEqual({ sample_id: LOT })
  })
  it('keeps reading legacy JSON', () => {
    expect(parseCardQr(JSON.stringify({ sample_id: LOT, tracking_number: 'x', template_id: TPL }))).toEqual({ sample_id: LOT, template_id: TPL })
  })
  it('returns null for anything else', () => {
    expect(parseCardQr('hello')).toBeNull()
  })
  it('isLotId accepts a uuid only', () => {
    expect(isLotId(LOT)).toBe(true)
    expect(isLotId('x')).toBe(false)
    expect(isLotId(undefined)).toBe(false)
  })
})
