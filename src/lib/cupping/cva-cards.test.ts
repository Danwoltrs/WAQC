import { describe, it, expect } from 'vitest'
import { expandCvaCards, guestKey, uniqueSampleIds } from './cva-cards'
import type { ThermalCuppingCardData } from '@/components/pdf/thermal-cupping-card'

function card(id: string, is_cva: boolean): ThermalCuppingCardData {
  return {
    sample_id: id,
    sample_number: `SAN-${id}`,
    tracking_number: `SAN-${id}/26`,
    template_id: `tpl-${id}`,
    template_name: 'T',
    template_scale_info: '1-9',
    attributes: [],
    num_cuppers: 2,
    qr_code: 'data:qr',
    is_cva,
  }
}

const roster = {
  cuppers: [
    { id: 'u1', full_name: 'Anderson Silva' },
    { id: 'u2', full_name: 'Bia Costa' },
  ],
  guests: [{ id: 'g1', name: 'Maria' }],
}

describe('expandCvaCards', () => {
  it('passes commodity cards through untouched, and first', () => {
    const commodity = card('b', false)
    const out = expandCvaCards([card('a', true), commodity], roster, { blankCopies: 5 })
    expect(out[0]).toBe(commodity)
    expect(out).toHaveLength(1 + 3)
  })

  it('makes one specialty card per cupper per sample; stacks contiguous, staff then guests', () => {
    const out = expandCvaCards([card('a', true), card('b', true)], roster, { blankCopies: 5 })
    expect(out.map((c) => [c.cupper_key, c.sample_id])).toEqual([
      ['u1', 'a'], ['u1', 'b'],
      ['u2', 'a'], ['u2', 'b'],
      ['g:g1', 'a'], ['g:g1', 'b'],
    ])
    expect(out[0].cupper_name).toBe('Anderson Silva')
    expect(out[4].cupper_name).toBe('Maria')
  })

  it('every copy keeps the lot link QR and the lot number', () => {
    const lot = { ...card('a', true), lot_number: 4 }
    const out = expandCvaCards([lot], roster, { blankCopies: 5 })
    expect(out.every((c) => c.qr_code === 'data:qr' && c.lot_number === 4)).toBe(true)
  })

  it('prints blank copies when nobody is on the roster', () => {
    const out = expandCvaCards([card('a', true)], { cuppers: [], guests: [] }, { blankCopies: 3 })
    expect(out).toHaveLength(3)
    expect(out.map((c) => c.cupper_name)).toEqual([undefined, undefined, undefined])
    expect(out[0].cupper_key).toBe('anon')
  })

  it('never prints zero copies', () => {
    expect(expandCvaCards([card('a', true)], { cuppers: [], guests: [] }, { blankCopies: 0 })).toHaveLength(1)
  })
})

describe('helpers', () => {
  it('uniqueSampleIds collapses the per-cupper copies', () => {
    expect(uniqueSampleIds([{ sample_id: 'a' }, { sample_id: 'a' }, { sample_id: 'b' }])).toEqual(['a', 'b'])
  })

  it('guestKey', () => {
    expect(guestKey('g1')).toBe('g:g1')
  })
})
