import { describe, expect, it } from 'vitest'
import { DECIMAL_TYPING, parseDecimal } from './decimal-input'
import { scoreStep } from '@/types/attribute-scales'

describe('decimal input', () => {
  it('takes a comma or a dot while typing', () => {
    for (const ok of ['', '3', '3.', '3,', '3.25', '3,25', '.5', ',5', '10']) expect(DECIMAL_TYPING.test(ok)).toBe(true)
    for (const bad of ['3.2.5', '3,2,5', '3.,5', 'a', '-1', '3 25']) expect(DECIMAL_TYPING.test(bad)).toBe(false)
  })

  it('reads either separator', () => {
    expect(parseDecimal('3,25')).toBe(3.25)
    expect(parseDecimal('4.50')).toBe(4.5)
    expect(parseDecimal('4,')).toBe(4)
    expect(parseDecimal(',5')).toBe(0.5)
    expect(parseDecimal('')).toBeNaN()
    expect(parseDecimal(',')).toBeNaN()
  })

  it('scores in quarter points unless the scale is finer or counted per cup', () => {
    expect(scoreStep({ type: 'numeric', min: 1, max: 7, increment: 0.5 })).toBe(0.25)
    expect(scoreStep({ type: 'numeric', min: 1, max: 10, increment: 1 })).toBe(0.25)
    expect(scoreStep({ type: 'numeric', min: 0, max: 10, increment: 0.1 })).toBe(0.1)
    expect(scoreStep({ type: 'numeric', min: 0, max: 10, increment: 2 })).toBe(2)
    expect(scoreStep({ type: 'wording', options: [{ label: 'Soft', value: 8, display_order: 0 }] })).toBe(0.25)
    expect(scoreStep({ type: 'boolean' })).toBeNull()
  })
})
