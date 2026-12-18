/**
 * One person, one seat at a calibration table, whatever device they come
 * back on. Pure rules; the server applies them (server.ts).
 *
 * - A signed-in WAQC user or a guest account is the same person on any
 *   device: their seats at one table fold into one.
 * - A guest without either is matched by name and company, once they say
 *   it is them.
 */

/** A name or company as people type it: case, accents, spacing and punctuation aside. */
export function personKey(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export const samePerson = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const k = personKey(a)
  return k !== '' && k === personKey(b)
}

/** The seat to keep: the one with the most lots scored, the earliest taken on a tie. */
export function keeperOf<T extends { id: string; joined_at: string }>(seats: T[], scored: ReadonlyMap<string, number>): T {
  return [...seats].sort(
    (a, b) => (scored.get(b.id) ?? 0) - (scored.get(a.id) ?? 0) || a.joined_at.localeCompare(b.joined_at) || a.id.localeCompare(b.id),
  )[0]
}

export interface ScoreRef {
  id: string
  sample_id: string
  updated_at: string
}

/**
 * Folding one seat's scores into the kept one: a lot the kept seat has not
 * scored moves over; on a lot both scored, the later save wins. `drop` are
 * the kept seat's rows a later save replaces (a seat scores a lot once).
 */
export function scoreMoves(kept: ScoreRef[], other: ScoreRef[]): { move: string[]; drop: string[] } {
  const byLot = new Map(kept.map((r) => [r.sample_id, r] as const))
  const move: string[] = []
  const drop: string[] = []
  for (const r of other) {
    const mine = byLot.get(r.sample_id)
    if (!mine) move.push(r.id)
    else if (r.updated_at > mine.updated_at) {
      drop.push(mine.id)
      move.push(r.id)
    }
  }
  return { move, drop }
}
