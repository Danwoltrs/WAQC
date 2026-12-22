import { describe, expect, it } from 'vitest'
import { isReferenceCupper } from './server'

describe('isReferenceCupper', () => {
  it('a Q grader is the Wolthers reference', () => {
    expect(isReferenceCupper({ is_cupper: true, is_q_grader: true })).toBe(true)
    expect(isReferenceCupper({ is_cupper: false, is_q_grader: true })).toBe(true)
  })
  it('a cupper who is not a Q grader cups, but is not the reference', () => {
    expect(isReferenceCupper({ is_cupper: true, is_q_grader: false })).toBe(false)
  })
  it('no marks, or no profile, is not the reference', () => {
    expect(isReferenceCupper({ is_cupper: false, is_q_grader: false })).toBe(false)
    expect(isReferenceCupper({ is_cupper: null, is_q_grader: null })).toBe(false)
    expect(isReferenceCupper(null)).toBe(false)
  })
})
