import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Codes and tokens for the calibration pages. Server only.
 *
 * - Session code: the public part of every QR link. 10 characters from an
 *   alphabet without look-alikes (no 0/o, 1/l/i), ~8 x 10^14 codes, so a
 *   session cannot be found by guessing.
 * - Guest token: 32 random bytes the phone keeps; only its SHA-256 is stored.
 * - Account link / session tokens: the same, for the optional account.
 */

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const CODE_LENGTH = 10

export function newSessionCode(): string {
  const bytes = randomBytes(CODE_LENGTH * 2)
  let out = ''
  // Rejection sampling keeps every character equally likely (256 % 31 != 0).
  const limit = 256 - (256 % CODE_ALPHABET.length)
  for (let i = 0; i < bytes.length && out.length < CODE_LENGTH; i++) {
    if (bytes[i] < limit) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  }
  while (out.length < CODE_LENGTH) out += CODE_ALPHABET[randomBytes(1)[0] % CODE_ALPHABET.length]
  return out
}

/** A code as typed or scanned: lower case, look-alikes left as they are (they simply will not match). */
export function normalizeCode(raw: string | null | undefined): string | null {
  if (!raw) return null
  const c = raw.trim().toLowerCase()
  return /^[a-z0-9]{6,32}$/.test(c) ? c : null
}

export function newToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex')
  const y = Buffer.from(b, 'hex')
  return x.length === y.length && timingSafeEqual(x, y)
}

/** The guest token from a request: `Authorization: Bearer <token>`. */
export function bearerToken(header: string | null): string | null {
  if (!header) return null
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(header.trim())
  return m ? m[1] : null
}
