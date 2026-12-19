/**
 * Flights: a session's lots split into rounds cupped one after the other.
 * Every lot is in a flight (1, 2, 3 ...) and the session names the flight on
 * the table now. Guests see that flight and the ones before it (still theirs
 * to change), rank each flight on its own, and the report gives each flight
 * its own section. Lot numbers do not change, so the printed cards match.
 */

export const MAX_FLIGHTS = 99

type InFlight = { flight?: number | null }

/** A lot's flight: 1 when it has none (a database before flights). */
export const flightOf = (s: InFlight): number => (Number.isInteger(s.flight) && s.flight! >= 1 ? s.flight! : 1)

export const isFlight = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_FLIGHTS

/** The flights the lots fill, in order: [1] for a session in one. */
export function flightsOf(samples: InFlight[]): number[] {
  const set = new Set(samples.map(flightOf))
  if (!set.size) set.add(1)
  return [...set].sort((a, b) => a - b)
}

/** More than one flight: only then do screens speak of flights at all. */
export const hasFlights = (samples: InFlight[]): boolean => flightsOf(samples).length > 1

/** The lots of one flight, in the order given. */
export const inFlight = <T extends InFlight>(samples: T[], flight: number): T[] => samples.filter((s) => flightOf(s) === flight)

/**
 * The flight on the table: the session's own when lots are in it, else the
 * nearest one before it, else the first.
 */
export function currentFlight(samples: InFlight[], active: number | null | undefined): number {
  const flights = flightsOf(samples)
  const a = isFlight(active) ? active : 1
  if (flights.includes(a)) return a
  const before = flights.filter((f) => f < a)
  return before.length ? before[before.length - 1] : flights[0]
}

/** What guests may see: the flight on the table and every one before it. */
export const guestCanSee = (s: InFlight, active: number): boolean => flightOf(s) <= active

/**
 * Flights renumbered 1, 2, 3 in order, so moving every lot out of a flight
 * leaves no gap. Returns the new flight of each lot that changes.
 */
export function compactFlights<T extends InFlight & { id: string }>(samples: T[]): Map<string, number> {
  const next = new Map(flightsOf(samples).map((f, k) => [f, k + 1] as const))
  const out = new Map<string, number>()
  for (const s of samples) {
    const to = next.get(flightOf(s))!
    if (to !== flightOf(s)) out.set(s.id, to)
  }
  return out
}

/** The active flight after compacting: where its lots went. */
export function compactedFlight(samples: InFlight[], active: number): number {
  return flightsOf(samples).indexOf(currentFlight(samples, active)) + 1
}

/** Everything from one id to another in list order, both included (Shift-click). */
export function rangeBetween(ids: string[], from: string, to: string): string[] {
  const a = ids.indexOf(from)
  const b = ids.indexOf(to)
  if (a < 0 || b < 0) return b >= 0 ? [to] : []
  return ids.slice(Math.min(a, b), Math.max(a, b) + 1)
}

/** A guest's ranking within one flight: their order kept to that flight's lots. */
export function orderWithin(order: string[], flightIds: string[]): string[] {
  const set = new Set(flightIds)
  return order.filter((id) => set.has(id))
}

/**
 * A guest's whole ranking with one flight's part replaced: the other flights'
 * rankings stay where they were, this flight's goes where it was (or last).
 */
export function replaceFlightOrder(order: string[], flightIds: string[], next: string[]): string[] {
  const set = new Set(flightIds)
  const at = order.findIndex((id) => set.has(id))
  const rest = order.filter((id) => !set.has(id))
  const mine = next.filter((id) => set.has(id))
  const i = at < 0 ? rest.length : order.slice(0, at).filter((id) => !set.has(id)).length
  return [...rest.slice(0, i), ...mine, ...rest.slice(i)]
}
