import { afterEach, describe, expect, it } from 'vitest'
import { reportSignature, secretMatches, tripsSecret, verifyReportLink } from './trips-secret'

const SECRET = 'test-secret-0123456789-abcdefghijklmnop'
const ID = '11111111-1111-4111-8111-111111111111'

describe('reportSignature', () => {
  it('matches the vector both repos share', () =>
    expect(reportSignature(ID, 'pt', 1767225600, SECRET)).toBe('89cea9296ae65958a21a42cebf497bdee6367aca3e23eb02091453d0ad1de8cd'))
})

describe('verifyReportLink', () => {
  const now = 1767225000
  const link = (exp: number, sig = reportSignature(ID, 'pt', exp, SECRET)) => ({ sessionId: ID, lang: 'pt', exp, sig })
  it('accepts a link 600 s ahead', () => expect(verifyReportLink(link(now + 600), SECRET, now)).toBe(true))
  it('refuses an expired link', () => expect(verifyReportLink(link(now - 1), SECRET, now)).toBe(false))
  it('refuses one too far ahead', () => expect(verifyReportLink(link(now + 901), SECRET, now)).toBe(false))
  it('refuses a changed digit', () => {
    const sig = reportSignature(ID, 'pt', now + 600, SECRET)
    const bad = sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0')
    expect(verifyReportLink(link(now + 600, bad), SECRET, now)).toBe(false)
  })
  it('refuses another language or a short signature', () => {
    expect(verifyReportLink({ ...link(now + 600), lang: 'en' }, SECRET, now)).toBe(false)
    expect(verifyReportLink(link(now + 600, 'abcd'), SECRET, now)).toBe(false)
  })
})

describe('secretMatches', () => {
  it('compares', () => {
    expect(secretMatches('abc', 'abc')).toBe(true)
    expect(secretMatches('abd', 'abc')).toBe(false)
    expect(secretMatches(null, 'abc')).toBe(false)
  })
})

describe('tripsSecret', () => {
  const was = process.env.TRIPS_QC_SECRET
  afterEach(() => { if (was === undefined) delete process.env.TRIPS_QC_SECRET; else process.env.TRIPS_QC_SECRET = was })
  it('is null when short or unset', () => {
    process.env.TRIPS_QC_SECRET = 'short'
    expect(tripsSecret()).toBeNull()
    delete process.env.TRIPS_QC_SECRET
    expect(tripsSecret()).toBeNull()
  })
  it('is the value when long enough', () => {
    process.env.TRIPS_QC_SECRET = SECRET
    expect(tripsSecret()).toBe(SECRET)
  })
})
