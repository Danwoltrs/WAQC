import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

/** The secret shared with the trips app; null (and the routes refuse) when unset or too short. */
export function tripsSecret(): string | null {
  const s = process.env.TRIPS_QC_SECRET
  return s && s.length >= 32 ? s : null
}

const digest = (s: string) => createHash('sha256').update(s).digest()

/** Constant-time comparison of the header trips sends. */
export function secretMatches(given: string | null, secret: string): boolean {
  if (given === null) return false
  return timingSafeEqual(digest(given), digest(secret))
}

/** Lowercase hex HMAC-SHA256 over `sessionId\nlang\nexp`, the same in the trips app. */
export function reportSignature(sessionId: string, lang: string, exp: number, secret: string): string {
  return createHmac('sha256', secret).update(`${sessionId}\n${lang}\n${exp}`).digest('hex')
}

/** A link is good while unexpired and no more than 900 s ahead (trips mints for 600 s). */
export function verifyReportLink(p: { sessionId: string; lang: string; exp: number; sig: string }, secret: string, nowSec: number): boolean {
  if (!Number.isFinite(p.exp) || !Number.isInteger(p.exp)) return false
  if (p.exp < nowSec || p.exp > nowSec + 900) return false
  if (!/^[0-9a-f]{64}$/.test(p.sig)) return false
  return timingSafeEqual(Buffer.from(p.sig, 'hex'), Buffer.from(reportSignature(p.sessionId, p.lang, p.exp, secret), 'hex'))
}
