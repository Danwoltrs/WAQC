import { PRE_CERTIFICATE_LOCK_MESSAGE } from '@/lib/pre-certificate'
import { computeContentLock, type LockableSample } from '@/lib/sample-edit-permissions'

export interface ScoreLock {
  locked: boolean
  message: string | null
}

/** The opening words of the save route's 423 text. */
export const SCORE_LOCK_PREFIX = 'Cupping scores are locked and cannot be edited.'

/**
 * Whether the cupping-score save route would refuse this lot, and why: the
 * content lock (7 days after the certificate, OCR scan) first, then the
 * pre-certificate lock. A lot keeps its own reason over a pre-certificate.
 */
export function scoreLockFor(sample: LockableSample, preCertificate: boolean): ScoreLock {
  const lock = computeContentLock(sample)
  if (lock.contentLocked) return { locked: true, message: `${SCORE_LOCK_PREFIX} ${lock.message}` }
  if (preCertificate) return { locked: true, message: `${SCORE_LOCK_PREFIX} ${PRE_CERTIFICATE_LOCK_MESSAGE}` }
  return { locked: false, message: null }
}
