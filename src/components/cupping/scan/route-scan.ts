import { isLotId, parseCardQr } from '@/lib/cupping/card-qr'

/** A lot on the screen the reader sits on. `label` is its tab text, `'{n} · {reference}'`. */
export interface ScanLot {
  id: string
  label: string
}

export type ScanResult =
  | { kind: 'not-card' }
  | { kind: 'here'; lot: ScanLot }
  | { kind: 'go'; href: string }
  | { kind: 'missing' }
  | { kind: 'failed' }

/**
 * Where a scanned card's lot is: on this screen, on the commodity queue
 * (`queueIds`, given only on the specialty screen), on one of the cupper's
 * specialty lists, or nowhere. Lot ids compare lower-cased, so a card from
 * another host or a hand-typed upper-case link still finds its lot. Only reads.
 */
export async function routeScan(
  raw: string,
  ctx: {
    here: ScanLot[]
    queueIds?: () => Promise<string[]>
    findCvaSession: (lotId: string) => Promise<string | null>
  },
): Promise<ScanResult> {
  try {
    const card = parseCardQr(raw)
    if (!card || !isLotId(card.sample_id)) return { kind: 'not-card' }
    const id = card.sample_id.toLowerCase()

    const lot = ctx.here.find((l) => l.id.toLowerCase() === id)
    if (lot) return { kind: 'here', lot }

    if (ctx.queueIds) {
      const queue = await ctx.queueIds()
      if (queue.some((q) => q.toLowerCase() === id)) return { kind: 'go', href: `/cupping?lot=${id}` }
    }

    const session = await ctx.findCvaSession(id)
    if (session) return { kind: 'go', href: `/cupping/cva/${encodeURIComponent(session)}?lot=${id}` }
    return { kind: 'missing' }
  } catch {
    return { kind: 'failed' }
  }
}
