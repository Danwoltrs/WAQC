import { describe, expect, it } from 'vitest'
import { sliderIntent, stepAt } from './slider-gesture'

describe('slider gesture', () => {
  it('waits until the finger has clearly moved', () => {
    expect(sliderIntent(0, 0)).toBeNull()
    expect(sliderIntent(5, -6)).toBeNull()
  })

  it('takes a scroll for a scroll, even with some drift sideways', () => {
    expect(sliderIntent(3, 20)).toBe('scroll')
    expect(sliderIntent(-12, 14)).toBe('scroll')
    expect(sliderIntent(10, 10)).toBe('scroll')
  })

  it('drags only when the finger goes sideways', () => {
    expect(sliderIntent(12, 2)).toBe('drag')
    expect(sliderIntent(-20, 9)).toBe('drag')
  })

  it('finds the step under the finger, the ends a thumb in', () => {
    // a 228 px track of 9 stops: the thumb's centre runs 14 to 214
    expect(stepAt(0, 0, 228, 9)).toBe(0)
    expect(stepAt(14, 0, 228, 9)).toBe(0)
    expect(stepAt(114, 0, 228, 9)).toBe(4)
    expect(stepAt(214, 0, 228, 9)).toBe(8)
    expect(stepAt(400, 0, 228, 9)).toBe(8)
    expect(stepAt(140, 100, 228, 9)).toBe(1)
    expect(stepAt(50, 0, 228, 1)).toBe(0)
  })
})
