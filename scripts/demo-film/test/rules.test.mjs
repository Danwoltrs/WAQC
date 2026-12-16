import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classify, READ_RPCS } from '../guard/rules.mjs'

const cfg = {
  supabaseOrigin: 'https://abc.supabase.co',
  appOrigin: 'http://localhost:3000',
  readRpcs: ['get_filter_options'],
  signIn: false,
}
const SB = 'https://abc.supabase.co'

/** @type {Array<[string, string, string, object?]>} */
const rows = [
  ['GET', 'http://localhost:3000/samples/qc', 'pass'],
  ['POST', 'http://localhost:3000/api/samples/bulk/print-tin-sleeves', 'pass'],
  ['POST', `${SB}/auth/v1/token?grant_type=refresh_token`, 'pass'],
  ['GET', `${SB}/auth/v1/user`, 'pass'],
  ['GET', `${SB}/rest/v1/samples?select=*`, 'swap'],
  ['HEAD', `${SB}/rest/v1/samples`, 'swap'],
  ['POST', `${SB}/rest/v1/samples`, 'fake-ok'],
  ['PATCH', `${SB}/rest/v1/samples?id=eq.1`, 'fake-ok'],
  ['PUT', `${SB}/rest/v1/samples`, 'fake-ok'],
  ['DELETE', `${SB}/rest/v1/samples?id=eq.1`, 'fake-ok'],
  ['POST', `${SB}/rest/v1/rpc/get_filter_options`, 'swap'],
  ['GET', `${SB}/rest/v1/rpc/get_filter_options?x=1`, 'swap'],
  ['POST', `${SB}/rest/v1/rpc/issue_certificate_number`, 'deny'],
  ['GET', `${SB}/storage/v1/object/public/logos/x.png`, 'placeholder'],
  ['POST', `${SB}/storage/v1/object/photos/x.jpg`, 'fake-ok'],
  ['GET', 'wss://abc.supabase.co/realtime/v1/websocket', 'deny'],
  ['GET', `${SB}/realtime/v1/websocket`, 'deny'],
  ['POST', `${SB}/functions/v1/anything`, 'deny'],
  ['GET', 'https://fonts.gstatic.com/s/inter/v13/x.ttf', 'pass'],
  ['GET', 'https://fonts.googleapis.com/css2?family=Inter', 'pass'],
  ['POST', 'https://fonts.gstatic.com/s/inter/v13/x.ttf', 'deny'],
  ['POST', 'https://graph.microsoft.com/v1.0/users/x/sendMail', 'deny'],
  ['POST', 'https://api.resend.com/emails', 'deny'],
  ['GET', 'https://login.microsoftonline.com/x', 'deny'],
  ['GET', 'https://login.microsoftonline.com/x', 'pass', { signIn: true }],
  ['GET', 'https://abc.supabase.co.evil.com/rest/v1/samples', 'deny'],
  ['GET', 'https://evil.com/?u=https://abc.supabase.co/rest/v1/samples', 'deny'],
  ['GET', 'not a url', 'deny'],
]

for (const [method, url, action, over] of rows) {
  test(`${method} ${url}${over ? ' ' + JSON.stringify(over) : ''} -> ${action}`, () => {
    assert.equal(classify({ method, url }, { ...cfg, ...over }).action, action)
  })
}

test('a denied rpc is named in the reason', () => {
  const v = classify({ method: 'POST', url: `${SB}/rest/v1/rpc/issue_certificate_number` }, cfg)
  assert.match(v.reason, /issue_certificate_number/)
})

test('sign-in traffic to the auth endpoints passes even when it writes', () => {
  assert.equal(classify({ method: 'POST', url: `${SB}/auth/v1/logout` }, cfg).action, 'pass')
})

test('method is compared without regard to case', () => {
  assert.equal(classify({ method: 'patch', url: `${SB}/rest/v1/samples` }, cfg).action, 'fake-ok')
})

test('READ_RPCS is a list', () => {
  assert.ok(Array.isArray(READ_RPCS))
})

test('the functions the app needs for reading are listed, the ones that write are not', () => {
  // Each listed function was read in database/migrations: LANGUAGE sql STABLE, selects only.
  assert.deepEqual([...READ_RPCS].sort(), ['certificate_list_filter_options', 'storage_lab_occupancy', 'storage_zone_history_events', 'waqc_access_kind'])
  for (const writes of ['generate_sample_number', 'generate_tracking_number', 'save_lab_floor_plan', 'save_storage_zones', 'void_certificate', 'create_sample_group']) {
    assert.ok(!READ_RPCS.includes(writes), writes)
  }
})

test('a data: or blob: address carries its own content and reaches nobody', () => {
  assert.equal(classify({ method: 'GET', url: 'data:application/octet-stream;base64,AGFzbQEAAAA=' }, cfg).action, 'pass')
  assert.equal(classify({ method: 'GET', url: 'blob:http://localhost:3000/5b1f' }, cfg).action, 'pass')
  assert.equal(classify({ method: 'GET', url: 'file:///etc/hosts' }, cfg).action, 'deny')
})
