import type { CuppingDefect } from '@/lib/cupping/lab-card'
import type { CupperSensory } from '@/lib/sensory'

/**
 * A cupper's card for one lot, kept on the phone until every attribute is
 * scored. Validation counts any saved score row as a finished cupper, so an
 * unfinished card must not reach the server.
 */
export interface LocalCard {
  v: 1
  attributes: Record<string, number | null>
  flavor_descriptor: string | null
  defects: CuppingDefect[]
  /** null: the cupper has not touched this lot's comments. */
  comments: string | null
  sensory: CupperSensory | null
  updated_at: string
}

export function localCardKey(cupperId: string, sampleId: string): string {
  return `waqc:cupping-phone:${cupperId}:${sampleId}`
}

/** null when missing, unparsable or of another version; never throws. */
export function readLocalCard(cupperId: string, sampleId: string): LocalCard | null {
  try {
    const raw = localStorage.getItem(localCardKey(cupperId, sampleId))
    if (!raw) return null
    const card = JSON.parse(raw) as unknown
    if (!card || typeof card !== 'object' || (card as { v?: unknown }).v !== 1) return null
    return card as LocalCard
  } catch {
    return null
  }
}

/** Swallows storage errors (full, private mode, no storage). */
export function writeLocalCard(cupperId: string, sampleId: string, card: LocalCard): void {
  try {
    localStorage.setItem(localCardKey(cupperId, sampleId), JSON.stringify(card))
  } catch {
    // The card stays in memory; the next change tries again.
  }
}

export function removeLocalCard(cupperId: string, sampleId: string): void {
  try {
    localStorage.removeItem(localCardKey(cupperId, sampleId))
  } catch {
    // Nothing to do: a card left behind is dropped once the lot has a server row.
  }
}
