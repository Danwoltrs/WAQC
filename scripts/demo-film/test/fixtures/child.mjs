// Runs one fetch or socket case inside a child process that was started with
// the server guard preloaded, and prints what it saw as one JSON line.
import net from 'node:net'

const [, , name] = process.argv
const base = process.env.NEXT_PUBLIC_SUPABASE_URL
const out = {}

async function read(res) {
  out.status = res.status
  out.contentRange = res.headers.get('content-range')
  out.contentType = res.headers.get('content-type')
  const buf = Buffer.from(await res.arrayBuffer())
  out.bytes = buf.length
  out.head = [...buf.subarray(0, 8)]
  out.text = buf.toString('utf8')
}

try {
  switch (name) {
    case 'get':
      await read(await fetch(`${base}/rest/v1/samples?select=*`))
      break
    case 'gzip':
      await read(await fetch(`${base}/rest/v1/gz`))
      break
    case 'patch':
      await read(await fetch(`${base}/rest/v1/samples?id=eq.1`, { method: 'PATCH', body: '{"a":1}' }))
      break
    case 'request-object':
      await read(await fetch(new Request(`${base}/rest/v1/samples?id=eq.1`, { method: 'DELETE' })))
      break
    case 'rpc':
      await read(await fetch(`${base}/rest/v1/rpc/issue_certificate_number`, { method: 'POST', body: '{}' }))
      break
    case 'storage':
      await read(await fetch(`${base}/storage/v1/object/public/logos/x.png`))
      break
    case 'empty':
      await read(await fetch(`${base}/rest/v1/empty`))
      break
    case 'head':
      await read(await fetch(`${base}/rest/v1/samples`, { method: 'HEAD' }))
      break
    case 'csv':
      await read(await fetch(`${base}/rest/v1/csv`))
      break
    case 'other-host':
      await read(await fetch('https://example.com/'))
      break
    case 'socket':
      await new Promise((resolve) => {
        const s = net.connect(443, 'example.com')
        s.on('connect', () => { out.connected = true; s.destroy(); resolve() })
        s.on('error', (e) => { out.error = { code: e.code, message: e.message }; resolve() })
      })
      break
    case 'socket-loopback':
      await new Promise((resolve) => {
        const u = new URL(base)
        const s = net.connect(Number(u.port), u.hostname)
        s.on('connect', () => { out.connected = true; s.destroy(); resolve() })
        s.on('error', (e) => { out.error = { code: e.code, message: e.message }; resolve() })
      })
      break
    default:
      throw new Error(`unknown case ${name}`)
  }
} catch (e) {
  out.error = { code: e.code ?? e.cause?.code, message: e.message }
}
console.log(JSON.stringify(out))
