import { describe, expect, it } from 'vitest'
import { calibrationReturnPath, decideRouteAccess, isApiPath, isPublicDocument, isPublicRoute, safeNextPath, signInReturn, withSignInReturn, type RouteDecision } from './route-access'

const allow: RouteDecision = { action: 'allow' }
const deny: RouteDecision = { action: 'deny', status: 403 }
const to = (path: string): RouteDecision => ({ action: 'redirect', to: path })

describe('isPublicRoute', () => {
  it('keeps today\'s public routes and adds the two new auth pages', () => {
    for (const p of ['/', '/auth/callback', '/auth/accept-invite', '/auth/portal-invite', '/auth/no-access',
      '/api/samples', '/certificate/SAG-1-26', '/embed/quadrant/1']) {
      expect(isPublicRoute(p)).toBe(true)
    }
    expect(isPublicRoute('/dashboard')).toBe(false)
    expect(isPublicRoute('/portal')).toBe(false)
  })
})

describe('decideRouteAccess', () => {
  it('not signed in: public allowed, the rest goes to sign-in', () => {
    expect(decideRouteAccess('/api/portal/accept', null)).toEqual(allow)
    expect(decideRouteAccess('/auth/portal-invite', null)).toEqual(allow)
    expect(decideRouteAccess('/dashboard', null)).toEqual(to('/'))
    expect(decideRouteAccess('/portal', null)).toEqual(to('/'))
  })

  it('staff: everything', () => {
    for (const p of ['/', '/dashboard', '/portal', '/api/samples', '/api/portal/me']) {
      expect(decideRouteAccess(p, 'staff')).toEqual(allow)
    }
  })

  it('external: portal, auth and public certificates only', () => {
    for (const p of ['/portal', '/portal/team', '/api/portal/samples', '/auth/no-access', '/certificate/X', '/api/certificate/X/pdf', '/embed/a']) {
      expect(decideRouteAccess(p, 'external')).toEqual(allow)
    }
    expect(decideRouteAccess('/', 'external')).toEqual(to('/portal'))
    expect(decideRouteAccess('/dashboard', 'external')).toEqual(to('/portal'))
    expect(decideRouteAccess('/portalx', 'external')).toEqual(to('/portal'))
    expect(decideRouteAccess('/api/samples', 'external')).toEqual(deny)
    expect(decideRouteAccess('/api/cupping/scores/aggregate', 'external')).toEqual(deny)
    expect(decideRouteAccess('/api/portalx', 'external')).toEqual(deny)
    expect(decideRouteAccess('/portal/', 'external')).toEqual(allow)
    expect(decideRouteAccess('/auth', 'external')).toEqual(allow)
    expect(decideRouteAccess('/api/embed/quadrant/1', 'external')).toEqual(allow)
    expect(decideRouteAccess('/api/certificates/X', 'external')).toEqual(deny)
  })

  it('none: the no-access page, accepting an invitation and getting a first staff profile', () => {
    for (const p of ['/auth/no-access', '/auth/callback', '/api/portal/accept', '/api/profiles/ensure', '/api/auth/invitation', '/certificate/X']) {
      expect(decideRouteAccess(p, 'none')).toEqual(allow)
    }
    expect(decideRouteAccess('/', 'none')).toEqual(to('/auth/no-access'))
    expect(decideRouteAccess('/portal', 'none')).toEqual(to('/auth/no-access'))
    expect(decideRouteAccess('/api/portal/me', 'none')).toEqual(deny)
    expect(decideRouteAccess('/api/samples', 'none')).toEqual(deny)
    expect(decideRouteAccess('/api/auth/other', 'none')).toEqual(deny)
  })
})

describe('isApiPath / isPublicDocument', () => {
  it('match whole segments only', () => {
    expect(isApiPath('/api')).toBe(true)
    expect(isApiPath('/api/x')).toBe(true)
    expect(isApiPath('/apix')).toBe(false)
    expect(isPublicDocument('/api/certificate/X/pdf')).toBe(true)
    expect(isPublicDocument('/api/certificates/X')).toBe(false)
  })
})

describe('safeNextPath', () => {
  it('keeps same-site paths and drops everything else', () => {
    expect(safeNextPath('/portal/team')).toBe('/portal/team')
    expect(safeNextPath('//evil.com')).toBe('/')
    expect(safeNextPath('/\\evil.com')).toBe('/')
    expect(safeNextPath('https://evil.com')).toBe('/')
    expect(safeNextPath('portal')).toBe('/')
    expect(safeNextPath(null)).toBe('/')
  })
})

describe('calibration guest pages', () => {
  it('are open to every caller; the staff side is not', () => {
    for (const kind of [null, 'none', 'external', 'staff'] as const) {
      for (const p of ['/calibrate/k7m2p9xq4r', '/calibrate/me', '/calibrate/verify', '/api/calibrate/k7m2p9xq4r/join', '/api/calibrate/account']) {
        expect(decideRouteAccess(p, kind)).toEqual({ action: 'allow' })
      }
    }
    expect(isPublicDocument('/calibration')).toBe(false)
    expect(isPublicDocument('/api/calibration/sessions')).toBe(false)
    expect(decideRouteAccess('/calibration', 'external')).toEqual({ action: 'redirect', to: '/portal' })
    expect(decideRouteAccess('/api/calibration/sessions', 'none')).toEqual({ action: 'deny', status: 403 })
    expect(decideRouteAccess('/calibration', null)).toEqual({ action: 'redirect', to: '/' })
  })
})

const LOT = '0f8a2c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b'
describe('signInReturn', () => {
  it('accepts the calibration page and the cupping lot link, exactly', () => {
    expect(signInReturn('/calibrate/abc123')).toBe('/calibrate/abc123')
    expect(signInReturn(`/cupping?lot=${LOT}`)).toBe(`/cupping?lot=${LOT}`)
  })
  it('also accepts a calibration started from a trip visit, as login-form now uses signInReturn for every return', () => {
    expect(signInReturn(`/calibration/new?visit=${LOT}`)).toBe(`/calibration/new?visit=${LOT}`)
    expect(signInReturn('/calibration/new?visit=x')).toBeNull()
  })
  it('refuses everything else', () => {
    for (const v of [null, undefined, '', '/dashboard', '//evil.com', '/cupping?lot=nope', `/cupping?lot=${LOT}&x=1`, `/cupping/?lot=${LOT}`, 'https://evil.com/cupping?lot=' + LOT, `/cupping?lot=${LOT}#x`, `/cupping?lot=${LOT}%0a`, `/\\evil.com`]) {
      expect(signInReturn(v)).toBeNull()
    }
  })
})
describe('withSignInReturn', () => {
  it('sends a signed-out scan to sign-in with the lot as next', () => {
    expect(withSignInReturn(to('/'), '/cupping', `?lot=${LOT}`)).toEqual(to(`/?next=${encodeURIComponent(`/cupping?lot=${LOT}`)}`))
  })
  it('keeps only the lot when other params ride along', () => {
    expect(withSignInReturn(to('/'), '/cupping', `?x=1&lot=${LOT}`)).toEqual(to(`/?next=${encodeURIComponent(`/cupping?lot=${LOT}`)}`))
  })
  it('leaves every other case alone', () => {
    expect(withSignInReturn(to('/'), '/cupping', '?lot=nope')).toEqual(to('/'))
    expect(withSignInReturn(to('/'), '/dashboard', `?lot=${LOT}`)).toEqual(to('/'))
    expect(withSignInReturn(allow, '/cupping', `?lot=${LOT}`)).toEqual(allow)
    expect(withSignInReturn(to('/portal'), '/cupping', `?lot=${LOT}`)).toEqual(to('/portal'))
  })
})

const V = '11111111-1111-4111-8111-111111111111'

describe('sign-in that comes back to a calibration', () => {
  it('sends a signed-out visitor of /calibration/new to sign-in with a way back', () => {
    expect(decideRouteAccess('/calibration/new', null, '?visit=' + V)).toEqual(to('/?next=%2Fcalibration%2Fnew%3Fvisit%3D' + V))
    expect(decideRouteAccess('/calibration', null, '')).toEqual(to('/'))
  })

  it('calibrationReturnPath accepts only a cupping card or a new-from-visit address', () => {
    expect(calibrationReturnPath('/calibration/new?visit=' + V)).toBe('/calibration/new?visit=' + V)
    expect(calibrationReturnPath('/calibration/new?visit=x')).toBeNull()
    expect(calibrationReturnPath('/calibrate/abcdef1234')).toBe('/calibrate/abcdef1234')
    expect(calibrationReturnPath('//evil.com')).toBeNull()
    expect(calibrationReturnPath(null)).toBeNull()
  })
})
