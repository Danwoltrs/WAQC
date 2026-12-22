import { describe, it, expect } from 'vitest'
import { planCardPrint } from './print-cards'
import type { CardTable } from './card-table'
import type { ThermalCuppingCardData } from '@/components/pdf/thermal-cupping-card'

function card(id: string, is_cva: boolean): ThermalCuppingCardData {
  return {
    sample_id: id,
    sample_number: id,
    tracking_number: '',
    template_id: `tpl-${id}`,
    template_name: 'T',
    template_scale_info: '1-9',
    attributes: [],
    num_cuppers: 2,
    qr_code: `qr-${id}`,
    is_cva,
  }
}

const roster = {
  cuppers: [
    { id: 'u1', full_name: 'Anderson Silva' },
    { id: 'u2', full_name: 'Bia Costa' },
  ],
  guests: [],
}

// commodity 1-2 on the regular table, specialty 1 on the CVA table
const tables = new Map<string, CardTable>([
  ['c1', { id: 'a-reg', date: '2026-12-22', number: 1 }],
  ['c2', { id: 'a-reg', date: '2026-12-22', number: 2 }],
  ['s1', { id: 'b-cva', date: '2026-12-22', number: 1 }],
])

describe('planCardPrint', () => {
  it('by default: one card per lot, a mixed table in table order', () => {
    const plan = planCardPrint([card('s1', true), card('c2', false), card('c1', false)], tables, roster, {
      paperForms: false,
      blankCopies: 3,
    })
    expect(plan.layout).toBe('lot')
    expect(plan.cards.map((c) => c.sample_id)).toEqual(['c1', 'c2', 's1'])
  })

  it('paper forms: one Affective form per cupper per specialty lot, commodity once', () => {
    const plan = planCardPrint([card('s1', true), card('c1', false)], tables, roster, {
      paperForms: true,
      blankCopies: 3,
    })
    expect(plan.layout).toBe('paper')
    expect(plan.cards.map((c) => [c.sample_id, c.cupper_key])).toEqual([
      ['c1', undefined],
      ['s1', 'u1'],
      ['s1', 'u2'],
    ])
  })

  it('paper forms: every copy keeps the lot link and its number', () => {
    const lot = { ...card('s1', true), lot_number: 1 }
    const plan = planCardPrint([lot], tables, roster, { paperForms: true, blankCopies: 3 })
    expect(plan.cards.every((c) => c.qr_code === 'qr-s1' && c.lot_number === 1)).toBe(true)
  })

  it('paper forms with nobody listed: blankCopies unnamed sets', () => {
    const plan = planCardPrint([card('s1', true)], tables, { cuppers: [], guests: [] }, {
      paperForms: true,
      blankCopies: 4,
    })
    expect(plan.cards).toHaveLength(4)
    expect(plan.cards.every((c) => c.cupper_name === undefined)).toBe(true)
  })
})
