// Decides what one outgoing request may do while the film is being captured.
// Pure. Default-deny: anything this file does not recognise is stopped.
//
// The decision is made on the request to Supabase itself, never on the app
// route's verb: some app GET routes write (the certificate PDF logs a
// download) and some app POST routes only read (bulk tin sleeves).

/** @typedef {{ action: 'pass'|'swap'|'placeholder'|'fake-ok'|'deny', reason: string }} Verdict */
/** @typedef {{ supabaseOrigin: string, appOrigin: string, readRpcs: string[], signIn: boolean }} GuardConfig */

/**
 * RPCs that only read. Each was added after reading its SQL: no INSERT, UPDATE,
 * DELETE, no sequence call. Anything not listed here is denied and named in the
 * guard log, so a missing one is loud.
 * @type {string[]}
 */
export const READ_RPCS = [
  'waqc_access_kind', // 20261014000001: sql STABLE, reads profiles and user_profiles. The app shell and the middleware call it on every page.
  'certificate_list_filter_options', // 20261019000000: sql STABLE, select distinct over certificates and samples.
  'storage_lab_occupancy', // 20261013000000: sql STABLE.
  'storage_zone_history_events', // 20261013000003: sql STABLE.
]

const SIGN_IN_HOSTS = new Set([
  'login.microsoftonline.com',
  'login.live.com',
  'login.microsoft.com',
  'aadcdn.msauth.net',
  'aadcdn.msftauth.net',
])
const FONT_HOSTS = new Set(['fonts.gstatic.com', 'fonts.googleapis.com'])
const READ_METHODS = new Set(['GET', 'HEAD'])

/** @param {string} value */
function hostOf(value) {
  try {
    return new URL(value).host
  } catch {
    return null
  }
}

/**
 * @param {{ method: string, url: string }} req
 * @param {GuardConfig} cfg
 * @returns {Verdict}
 */
export function classify(req, cfg) {
  const method = String(req.method || 'GET').toUpperCase()
  let url
  try {
    url = new URL(req.url)
  } catch {
    return { action: 'deny', reason: 'unparseable url' }
  }
  const read = READ_METHODS.has(method)

  // Content carried inside the address itself: nothing is asked of anybody.
  if (url.protocol === 'data:' || url.protocol === 'blob:') return { action: 'pass', reason: 'inline content' }

  if (url.host === hostOf(cfg.appOrigin)) return { action: 'pass', reason: 'the local app' }

  if (url.host === hostOf(cfg.supabaseOrigin)) {
    const path = url.pathname
    if (path.startsWith('/auth/v1/')) return { action: 'pass', reason: 'sign-in' }
    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.slice('/rest/v1/rpc/'.length).split('/')[0]
      return cfg.readRpcs.includes(name)
        ? { action: 'swap', reason: `read rpc ${name}` }
        : { action: 'deny', reason: `rpc ${name} is not on the read-only list` }
    }
    if (path === '/rest/v1' || path.startsWith('/rest/v1/')) {
      return read
        ? { action: 'swap', reason: 'table read' }
        : { action: 'fake-ok', reason: `table write ${method} ${path}` }
    }
    if (path.startsWith('/storage/v1/')) {
      return read
        ? { action: 'placeholder', reason: 'stored image' }
        : { action: 'fake-ok', reason: `storage write ${method} ${path}` }
    }
    return { action: 'deny', reason: `supabase ${path.split('/').slice(1, 3).join('/')}` }
  }

  if (FONT_HOSTS.has(url.host) && read && url.protocol === 'https:') return { action: 'pass', reason: 'fonts' }
  if (cfg.signIn && SIGN_IN_HOSTS.has(url.host) && url.protocol === 'https:') {
    return { action: 'pass', reason: 'microsoft sign-in' }
  }
  return { action: 'deny', reason: `host ${url.host}` }
}
