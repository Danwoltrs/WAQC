// The cupping card QR: a link a phone camera opens, `<origin>/cupping?lot=<sample uuid>`.
// This module imports nothing: middleware code (route-access) imports it too.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isLotId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function cardQrLink(sampleId: string, origin: string): string {
  return `${origin.replace(/\/+$/, '')}/cupping?lot=${sampleId}`
}

export interface CardQr {
  sample_id: string
  template_id?: string
}

// Reads every card the lab has printed:
// 1. Link: "https://<host>/cupping?lot=<sample uuid>"
// 2. "WAQC:sample_id:tracking_number[:template_id]" (template taken only when the last part is a UUID)
// 3. Legacy JSON: {"sample_id":"...","tracking_number":"...","template_id":"..."}
export function parseCardQr(raw: string): CardQr | null {
  if (raw.startsWith('WAQC:')) {
    const parts = raw.split(':')
    if (parts.length >= 3) {
      const out: CardQr = { sample_id: parts[1] }
      if (parts.length >= 4 && isLotId(parts[parts.length - 1])) {
        out.template_id = parts[parts.length - 1]
      }
      return out
    }
  }

  try {
    const url = new URL(raw)
    if (url.pathname.replace(/\/+$/, '') === '/cupping') {
      const lot = url.searchParams.get('lot')
      if (isLotId(lot)) return { sample_id: lot }
    }
    return null
  } catch { /* not a link */ }

  try {
    const parsed = JSON.parse(raw)
    if (parsed && parsed.sample_id && parsed.tracking_number) {
      const out: CardQr = { sample_id: parsed.sample_id }
      if (parsed.template_id) out.template_id = parsed.template_id
      return out
    }
  } catch { /* not JSON */ }

  return null
}
