// src/lib/auth/route-access.ts
import type { AccessKind } from './access-kind'
import { isLotId } from '../cupping/card-qr'

/**
 * Which pages and APIs each kind of caller may reach (spec §7.2). Every API
 * route still checks its own caller; this is the outer wall that stops
 * clients and strangers reaching staff routes that only check for a login.
 */

export type RouteDecision =
  | { action: 'allow' }
  | { action: 'redirect'; to: string }
  | { action: 'deny'; status: 403 }

const PUBLIC_PAGES = new Set(['/', '/auth/callback', '/auth/accept-invite', '/auth/portal-invite', '/auth/no-access'])

/** `path` is `base` itself or below it ("/portal" and "/portal/team", never "/portalx"). */
function under(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`)
}

const ALLOW: RouteDecision = { action: 'allow' }
const DENY: RouteDecision = { action: 'deny', status: 403 }

/** Not signed in: unchanged from before (API routes check for themselves). */
export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_PAGES.has(pathname) || under(pathname, '/api') || under(pathname, '/certificate') || under(pathname, '/embed') || under(pathname, '/calibrate')
}

/** An API path ("/api" itself or below it, never "/apix"). */
export function isApiPath(pathname: string): boolean {
  return under(pathname, '/api')
}

/** Only a same-site absolute path may be a post-sign-in destination; anything else becomes '/'. */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/'
  return value
}

/**
 * Open to everyone, signed in or not, whatever their kind. /calibrate/* is the
 * calibration cupping guests reach by scanning a sample card (no login); its
 * API authenticates the guest's own token. Staff manage sessions under
 * /calibration, which stays staff-only.
 */
export function isPublicDocument(p: string): boolean {
  return (
    under(p, '/certificate') || under(p, '/api/certificate') || under(p, '/embed') || under(p, '/api/embed') ||
    under(p, '/calibrate') || under(p, '/api/calibrate')
  )
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Where sign-in may send a visitor back to: a cupping card, or a calibration
 * started from a trip visit. Nothing else.
 */
export function calibrationReturnPath(next: string | null): string | null {
  if (!next) return null
  if (/^\/calibrate\/[a-z0-9]{6,32}$/.test(next)) return next
  const m = /^\/calibration\/new\?visit=([^&#]+)$/.exec(next)
  return m && UUID.test(m[1]) ? next : null
}

export function decideRouteAccess(pathname: string, kind: AccessKind | null, search = ''): RouteDecision {
  if (kind === null) {
    if (isPublicRoute(pathname)) return ALLOW
    if (pathname === '/calibration/new') return { action: 'redirect', to: `/?next=${encodeURIComponent(pathname + search)}` }
    return { action: 'redirect', to: '/' }
  }
  if (kind === 'staff') return ALLOW

  const isApi = isApiPath(pathname)

  if (kind === 'external') {
    const allowed = under(pathname, '/portal') || under(pathname, '/api/portal') || under(pathname, '/auth') || isPublicDocument(pathname)
    if (allowed) return ALLOW
    return isApi ? DENY : { action: 'redirect', to: '/portal' }
  }

  const allowed =
    under(pathname, '/auth') ||
    isPublicDocument(pathname) ||
    pathname === '/api/portal/accept' ||
    pathname === '/api/profiles/ensure' ||
    pathname === '/api/auth/invitation'
  if (allowed) return ALLOW
  return isApi ? DENY : { action: 'redirect', to: '/auth/no-access' }
}

/**
 * The page to return to after sign-in: a calibration page (calibrationReturnPath)
 * or '/cupping?lot=<uuid>', exactly; anything else null.
 */
export function signInReturn(next: string | null | undefined): string | null {
  if (!next) return null
  const calibration = calibrationReturnPath(next)
  if (calibration) return calibration
  const prefix = '/cupping?lot='
  if (!next.startsWith(prefix)) return null
  const lot = next.slice(prefix.length)
  return isLotId(lot) ? next : null
}

/** A signed-out visit to /cupping?lot=<uuid> keeps the lot through sign-in; every other decision passes through. */
export function withSignInReturn(decision: RouteDecision, pathname: string, search: string): RouteDecision {
  if (decision.action !== 'redirect' || decision.to !== '/' || pathname !== '/cupping') return decision
  const lot = new URLSearchParams(search).get('lot')
  if (!isLotId(lot)) return decision
  return { action: 'redirect', to: `/?next=${encodeURIComponent(`/cupping?lot=${lot}`)}` }
}
