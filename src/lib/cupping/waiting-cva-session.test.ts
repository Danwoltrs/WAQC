import { describe, it, expect, vi } from 'vitest'
import { loadWaitingCvaSessionId, pickWaitingCvaSession } from './waiting-cva-session'

type Row = Record<string, any>

/** Records each filter and applies it to the seeded rows when awaited. */
function fakeDb(tables: Record<string, Row[]>) {
  const reads: Array<{ table: string; calls: Array<[string, any[]]> }> = []
  return {
    reads,
    from(table: string) {
      const calls: Array<[string, any[]]> = []
      reads.push({ table, calls })
      const run = () => {
        let rows = [...(tables[table] ?? [])]
        for (const [op, args] of calls) {
          if (op === 'eq') rows = rows.filter((r) => r[args[0]] === args[1])
          if (op === 'gte') rows = rows.filter((r) => (r[args[0]] ?? '') >= args[1])
          if (op === 'in') rows = rows.filter((r) => (args[1] as any[]).includes(r[args[0]]))
          if (op === 'filter' && args[1] === 'cs') {
            const needle = JSON.parse(args[2]) as string[]
            rows = rows.filter((r) => needle.every((n) => (r[args[0]] ?? []).includes(n)))
          }
          if (op === 'order') rows.sort((a, b) => (a[args[0]] < b[args[0]] ? 1 : a[args[0]] > b[args[0]] ? -1 : 0))
        }
        return rows
      }
      const chain: any = { then: (resolve: (v: any) => void) => resolve({ data: run(), error: null }) }
      for (const op of ['select', 'eq', 'in', 'gte', 'filter', 'order']) {
        chain[op] = (...args: any[]) => { calls.push([op, args]); return chain }
      }
      return chain
    },
  }
}

const today = new Date('2026-12-22T10:00:00Z')
const session = (id: string, date: string, lots: string[], over: Row = {}) => ({
  id, session_type: 'cva', session_date: date, created_at: `${date}T08:00:00Z`, sample_ids: lots, cupper_ids: ['me'], ...over,
})
const lot = (id: string, over: Row = {}) => ({ id, lab_source_sample_id: null, deleted_at: null, ...over })

describe('pickWaitingCvaSession', () => {
  const a = { id: 'a', sample_ids: ['l1'], session_date: '2026-12-10' }
  const b = { id: 'b', sample_ids: ['l2'], session_date: '2026-12-20' }

  it('picks the newest session holding an open lot', () => {
    expect(pickWaitingCvaSession([a, b], new Set(['l1', 'l2']))).toBe('b')
  })
  it('skips a session whose lots are all decided', () => {
    expect(pickWaitingCvaSession([a, b], new Set(['l1']))).toBe('a')
  })
  it('null when no session holds an open lot', () => {
    expect(pickWaitingCvaSession([a, b], new Set())).toBeNull()
  })
})

describe('loadWaitingCvaSessionId', () => {
  it('reads sessions from 14 days back', async () => {
    const db = fakeDb({ cupping_sessions: [] })
    await loadWaitingCvaSessionId(db, 'me', today)
    const read = db.reads.find((r) => r.table === 'cupping_sessions')!
    expect(read.calls).toContainEqual(['gte', ['session_date', '2026-12-08']])
    expect(read.calls).toContainEqual(['eq', ['session_type', 'cva']])
    expect(read.calls).toContainEqual(['filter', ['cupper_ids', 'cs', JSON.stringify(['me'])]])
  })

  it('a deleted lot is not waiting', async () => {
    const db = fakeDb({
      cupping_sessions: [session('s1', '2026-12-20', ['l1'])],
      samples: [lot('l1', { deleted_at: '2026-12-21T00:00:00Z' })],
      quality_assessments: [],
    })
    expect(await loadWaitingCvaSessionId(db, 'me', today)).toBeNull()
  })

  it("a lot decided on its lab unit's newest row is not waiting", async () => {
    const db = fakeDb({
      cupping_sessions: [session('s1', '2026-12-20', ['l1'])],
      samples: [lot('l1', { lab_source_sample_id: 'lab1' })],
      quality_assessments: [
        { sample_id: 'lab1', cva_passed: null, created_at: '2026-12-19T00:00:00Z' },
        { sample_id: 'lab1', cva_passed: true, created_at: '2026-12-21T00:00:00Z' },
      ],
    })
    expect(await loadWaitingCvaSessionId(db, 'me', today)).toBeNull()
  })

  it('a lot with no assessment row is waiting', async () => {
    const db = fakeDb({
      cupping_sessions: [session('s1', '2026-12-20', ['l1'])],
      samples: [lot('l1')],
      quality_assessments: [],
    })
    expect(await loadWaitingCvaSessionId(db, 'me', today)).toBe('s1')
  })

  it('no sessions: null, without reading lots', async () => {
    const db = fakeDb({ cupping_sessions: [] })
    expect(await loadWaitingCvaSessionId(db, 'me', today)).toBeNull()
    expect(db.reads.map((r) => r.table)).toEqual(['cupping_sessions'])
  })
})
