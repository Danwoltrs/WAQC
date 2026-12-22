import { selectInChunks } from '@/lib/supabase-in-chunks'
import { CVA_SESSION_TYPE, cvaSampleIds } from '@/lib/cupping-protocol-scope'

/**
 * The number printed in the middle of a lab cupping card's QR is the lot's
 * place in its cupping session (1-based). There are two sequences, one per
 * screen: a commodity lot numbers from its cupper-assignment session
 * (`session_type = 'regular'`), a specialty lot from its CVA list
 * (`session_type = 'cva'`), so the card matches the CVA phone screen's tabs.
 * The one-lot handwritten and digital sessions the score routes create never
 * take a lot, and a lot never numbers from the other sequence. A lot held by several
 * sessions takes the newest one: latest session_date, then created_at, then the
 * id that sorts last; a missing value counts as the oldest at each level.
 */

export interface CardTableSession {
  id: string
  sample_ids: string[] | null
  session_date: string | null
  created_at?: string | null
}

export interface CardTable {
  id: string
  date: string | null
  number: number
}

/** Positive when `a` is newer than `b`. */
export function compareNewness(a: CardTableSession, b: CardTableSession): number {
  const da = a.session_date ?? ''
  const db = b.session_date ?? ''
  if (da !== db) return da < db ? -1 : 1
  const ca = a.created_at ?? ''
  const cb = b.created_at ?? ''
  if (ca !== cb) return ca < cb ? -1 : 1
  if (a.id === b.id) return 0
  return a.id < b.id ? -1 : 1
}

export function cardTables(
  sessions: CardTableSession[],
  sampleIds: string[]
): Map<string, CardTable> {
  const wanted = new Set(sampleIds)
  const best = new Map<string, { session: CardTableSession; number: number }>()

  for (const session of sessions) {
    const ids = session.sample_ids ?? []
    ids.forEach((sampleId, index) => {
      if (!wanted.has(sampleId)) return
      const current = best.get(sampleId)
      if (!current || compareNewness(session, current.session) > 0) {
        best.set(sampleId, { session, number: index + 1 })
      }
    })
  }

  const result = new Map<string, CardTable>()
  for (const [sampleId, { session, number }] of best) {
    result.set(sampleId, { id: session.id, date: session.session_date, number })
  }
  return result
}

export async function loadCardTables(
  db: any,
  sampleIds: string[]
): Promise<Map<string, CardTable>> {
  if (sampleIds.length === 0) return new Map()

  const specialty = await cvaSampleIds(db, sampleIds)
  const commodityIds = sampleIds.filter(id => !specialty.has(id))
  const specialtyIds = sampleIds.filter(id => specialty.has(id))

  const read = async (sessionType: string, ids: string[]) => {
    if (ids.length === 0) return new Map<string, CardTable>()
    const { data, error } = await selectInChunks<CardTableSession>(ids, chunk =>
      db
        .from('cupping_sessions')
        .select('id, sample_ids, session_date, created_at')
        .eq('session_type', sessionType)
        .overlaps('sample_ids', chunk)
    )
    if (error) throw new Error(error.message ?? 'Could not read cupping sessions')
    return cardTables(data ?? [], ids)
  }

  const [commodity, cva] = await Promise.all([
    read('regular', commodityIds),
    read(CVA_SESSION_TYPE, specialtyIds),
  ])
  return new Map([...commodity, ...cva])
}

/** Oldest table first (undated oldest of all), then number; no table goes last. Stable. */
export function sortCardsByTable<T extends { sample_id: string }>(
  cards: T[],
  tables: Map<string, CardTable>
): T[] {
  return cards
    .map((card, index) => ({ card, index, table: tables.get(card.sample_id) }))
    .sort((a, b) => {
      if (!a.table || !b.table) {
        if (a.table) return -1
        if (b.table) return 1
        return a.index - b.index
      }
      const da = a.table.date ?? ''
      const db = b.table.date ?? ''
      if (da !== db) return da < db ? -1 : 1
      if (a.table.id !== b.table.id) return a.table.id < b.table.id ? -1 : 1
      if (a.table.number !== b.table.number) return a.table.number - b.table.number
      return a.index - b.index
    })
    .map(entry => entry.card)
}

export function tableCount(tables: Map<string, CardTable>, sampleIds: string[]): number {
  const ids = new Set<string>()
  for (const sampleId of sampleIds) {
    const table = tables.get(sampleId)
    if (table) ids.add(table.id)
  }
  return ids.size
}
