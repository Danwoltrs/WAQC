import type { ThermalCuppingCardData } from '@/components/pdf/thermal-cupping-card'
import type { GuestCupper } from './roster'

export interface CardRoster {
  cuppers: { id: string; full_name: string }[]
  guests: GuestCupper[]
}

export const ANON_CUPPER_KEY = 'anon'

export const guestKey = (guestId: string) => `g:${guestId}`

interface Recipient {
  key: string
  name?: string
}

function recipients(roster: CardRoster, blankCopies: number): Recipient[] {
  const staff = roster.cuppers.map((c) => ({ key: c.id, name: c.full_name }))
  const guests = roster.guests.map((g) => ({ key: guestKey(g.id), name: g.name }))
  const named = [...staff, ...guests]
  if (named.length > 0) return named
  return Array.from({ length: Math.max(1, blankCopies) }, () => ({ key: ANON_CUPPER_KEY }))
}

/**
 * Commodity cards pass through first, in input order (one per sample, all
 * cuppers on it). Specialty cards are expanded one per (cupper, sample) — the
 * Affective form is single-cupper by construction — with each cupper's stack
 * contiguous, staff in roster order then guests, so a printed pile can be
 * handed over per person. With nobody on the roster, `blankCopies` unnamed
 * sets print. Every copy keeps the lot's own `qr_code` (the lot link) and
 * `lot_number`.
 */
export function expandCvaCards(
  cards: ThermalCuppingCardData[],
  roster: CardRoster,
  opts: { blankCopies: number },
): ThermalCuppingCardData[] {
  const commodity = cards.filter((c) => !c.is_cva)
  const specialty = cards.filter((c) => c.is_cva)
  if (specialty.length === 0) return commodity

  const expanded: ThermalCuppingCardData[] = []
  for (const who of recipients(roster, opts.blankCopies)) {
    for (const base of specialty) {
      expanded.push({ ...base, cupper_key: who.key, cupper_name: who.name })
    }
  }
  return [...commodity, ...expanded]
}

/** The stage advance and the printed stamp are per sample; several cards now share one. */
export function uniqueSampleIds(cards: Pick<ThermalCuppingCardData, 'sample_id'>[]): string[] {
  return [...new Set(cards.map((c) => c.sample_id).filter(Boolean))]
}
