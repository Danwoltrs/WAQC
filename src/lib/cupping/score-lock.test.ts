import { describe, it, expect } from 'vitest'
import { PRE_CERTIFICATE_LOCK_MESSAGE } from '@/lib/pre-certificate'
import { scoreLockFor, SCORE_LOCK_PREFIX } from './score-lock'

const open = { locked: false, scanned_at: null, certificate_generated_at: null }

describe('scoreLockFor', () => {
  it('leaves an open lot open', () => expect(scoreLockFor(open, false)).toEqual({ locked: false, message: null }))
  it("locks a scanned lot with the save route's words", () => {
    const l = scoreLockFor({ locked: true, scanned_at: '2026-12-01T00:00:00Z', certificate_generated_at: null }, false)
    expect(l.locked).toBe(true)
    expect(l.message).toMatch(/^Cupping scores are locked and cannot be edited\. .*OCR scan/)
  })
  it('locks a lot 7 days after its certificate', () => {
    const eight = new Date(Date.now() - 8 * 86_400_000).toISOString()
    expect(scoreLockFor({ ...open, certificate_generated_at: eight }, false).message).toMatch(/7 days/)
  })
  it('locks a lot with a pre-certificate', () =>
    expect(scoreLockFor(open, true).message).toBe(`${SCORE_LOCK_PREFIX} ${PRE_CERTIFICATE_LOCK_MESSAGE}`))
  it("keeps the lot's own reason over a pre-certificate", () =>
    expect(
      scoreLockFor({ locked: true, scanned_at: '2026-12-01T00:00:00Z', certificate_generated_at: null }, true).message,
    ).toMatch(/OCR scan/))
})
