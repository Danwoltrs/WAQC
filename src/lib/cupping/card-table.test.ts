import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cardTables, loadCardTables, sortCardsByTable, tableCount } from './card-table'

const { cvaSampleIds } = vi.hoisted(() => ({ cvaSampleIds: vi.fn() }))
vi.mock('@/lib/cupping-protocol-scope', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/cupping-protocol-scope')>()),
  cvaSampleIds,
}))

describe('cardTables', () => {
  it('numbers a lot by its place in its session', () => {
    const m = cardTables([{ id: 's1', sample_ids: ['a', 'b', 'c'], session_date: '2026-12-01' }], ['b'])
    expect(m.get('b')).toEqual({ id: 's1', date: '2026-12-01', number: 2 })
  })
  it('takes the newest session holding the lot', () => {
    const m = cardTables([
      { id: 's1', sample_ids: ['a', 'b'], session_date: '2026-12-01' },
      { id: 's2', sample_ids: ['c', 'a'], session_date: '2026-12-20' },
    ], ['a'])
    expect(m.get('a')).toEqual({ id: 's2', date: '2026-12-20', number: 2 })
  })
  it('breaks a date tie by the id that sorts last', () => {
    const m = cardTables([
      { id: 'b-id', sample_ids: ['x'], session_date: '2026-12-20' },
      { id: 'a-id', sample_ids: ['y', 'x'], session_date: '2026-12-20' },
    ], ['x'])
    expect(m.get('x')?.id).toBe('b-id')
  })
  it('breaks a same-day tie by created_at, even when the older one has the later id', () => {
    const m = cardTables([
      { id: 'z-id', sample_ids: ['x'], session_date: '2026-12-20', created_at: '2026-12-20T08:00:00Z' },
      { id: 'a-id', sample_ids: ['y', 'x'], session_date: '2026-12-20', created_at: '2026-12-20T15:00:00Z' },
    ], ['x'])
    expect(m.get('x')).toEqual({ id: 'a-id', date: '2026-12-20', number: 2 })
  })
  it('counts a session without a date as the oldest', () => {
    const m = cardTables([
      { id: 's1', sample_ids: ['a'], session_date: null },
      { id: 's2', sample_ids: ['z', 'a'], session_date: '2026-01-01' },
    ], ['a'])
    expect(m.get('a')?.id).toBe('s2')
  })
  it('leaves out a lot no session holds, and lots not asked for', () => {
    const m = cardTables([{ id: 's1', sample_ids: ['a', 'b'], session_date: '2026-12-01' }], ['a', 'q'])
    expect([...m.keys()]).toEqual(['a'])
  })
  it('ignores the same session listed twice (chunked reads)', () => {
    const s = { id: 's1', sample_ids: ['a', 'b'], session_date: '2026-12-01' }
    expect(cardTables([s, { ...s }], ['b']).get('b')?.number).toBe(2)
  })
  it('tolerates a session with null sample_ids', () => {
    expect(cardTables([{ id: 's1', sample_ids: null, session_date: null }], ['a']).size).toBe(0)
  })
})

function fakeDb(result: { data: any; error: any }) {
  const calls: any[] = []
  const db = {
    from: (table: string) => {
      const rec: any = { table, ops: [] }
      calls.push(rec)
      const chain: any = {
        select: (cols: string) => { rec.ops.push(['select', cols]); return chain },
        eq: (c: string, v: any) => { rec.ops.push(['eq', c, v]); return chain },
        overlaps: (c: string, v: any) => { rec.ops.push(['overlaps', c, v]); return Promise.resolve(result) },
      }
      return chain
    },
  }
  return { db, calls }
}

describe('loadCardTables', () => {
  beforeEach(() => {
    cvaSampleIds.mockReset()
    cvaSampleIds.mockResolvedValue(new Set())
  })
  it('reads commodity sessions overlapping the lots and applies the rule', async () => {
    const { db, calls } = fakeDb({
      data: [{ id: 's1', sample_ids: ['a', 'b'], session_date: '2026-12-01' }],
      error: null,
    })
    const m = await loadCardTables(db, ['b'])
    expect(calls).toHaveLength(1)
    expect(calls[0].table).toBe('cupping_sessions')
    const sel = calls[0].ops.find((o: any[]) => o[0] === 'select')[1] as string
    for (const col of ['id', 'sample_ids', 'session_date', 'created_at']) expect(sel).toContain(col)
    expect(calls[0].ops).toContainEqual(['eq', 'session_type', 'regular'])
    expect(calls[0].ops).toContainEqual(['overlaps', 'sample_ids', ['b']])
    expect(m.get('b')).toEqual({ id: 's1', date: '2026-12-01', number: 2 })
  })
  it('does not let a newer handwritten or digital session take the lot', async () => {
    const rows = [
      { id: 'reg', session_type: 'regular', sample_ids: ['a', 'b'], session_date: '2026-12-01', created_at: null },
      { id: 'hw', session_type: 'handwritten', sample_ids: ['b'], session_date: '2026-12-20', created_at: null },
      { id: 'dg', session_type: 'digital', sample_ids: ['b'], session_date: '2026-12-21', created_at: null },
    ]
    const db = {
      from: () => {
        let eq: [string, any] | null = null
        const chain: any = {
          select: () => chain,
          eq: (c: string, v: any) => { eq = [c, v]; return chain },
          overlaps: () => Promise.resolve({ data: rows.filter(r => !eq || (r as any)[eq[0]] === eq[1]), error: null }),
        }
        return chain
      },
    }
    const m = await loadCardTables(db, ['b'])
    expect(m.get('b')).toEqual({ id: 'reg', date: '2026-12-01', number: 2 })
  })
  it('throws when the read fails', async () => {
    const { db } = fakeDb({ data: null, error: { message: 'x' } })
    await expect(loadCardTables(db, ['a'])).rejects.toThrow('x')
  })
  it('returns an empty map for no lots without reading', async () => {
    const { db, calls } = fakeDb({ data: [], error: null })
    expect((await loadCardTables(db, [])).size).toBe(0)
    expect(calls).toHaveLength(0)
  })
})

function typedDb(rows: Record<string, any[]>) {
  const overlapsBy: Record<string, string[][]> = {}
  const db = {
    from: () => {
      let type = ''
      const chain: any = {
        select: () => chain,
        eq: (_c: string, v: string) => { type = v; return chain },
        overlaps: (_c: string, v: string[]) => {
          ;(overlapsBy[type] ??= []).push(v)
          return Promise.resolve({ data: rows[type] ?? [], error: null })
        },
      }
      return chain
    },
  }
  return { db, overlapsBy }
}

describe('loadCardTables specialty lots', () => {
  beforeEach(() => {
    cvaSampleIds.mockReset()
    cvaSampleIds.mockResolvedValue(new Set())
  })
  it('numbers a specialty lot from its CVA list and a commodity lot from its regular session', async () => {
    cvaSampleIds.mockResolvedValue(new Set(['spec']))
    const { db } = typedDb({
      regular: [{ id: 'r1', sample_ids: ['x', 'comm'], session_date: '2026-12-20' }],
      cva: [{ id: 'c1', sample_ids: ['spec'], session_date: '2026-12-21' }],
    })
    const m = await loadCardTables(db, ['comm', 'spec'])
    expect(m.get('comm')).toEqual({ id: 'r1', date: '2026-12-20', number: 2 })
    expect(m.get('spec')).toEqual({ id: 'c1', date: '2026-12-21', number: 1 })
  })
  it('never numbers a specialty lot from a regular session', async () => {
    cvaSampleIds.mockResolvedValue(new Set(['spec']))
    const { db } = typedDb({
      regular: [{ id: 'r1', sample_ids: ['spec'], session_date: '2026-12-20' }],
    })
    expect((await loadCardTables(db, ['spec'])).has('spec')).toBe(false)
  })
  it('reads each session type only for its own lots', async () => {
    cvaSampleIds.mockResolvedValue(new Set(['spec']))
    const { db, overlapsBy } = typedDb({})
    await loadCardTables(db, ['comm', 'spec'])
    expect(overlapsBy.regular).toEqual([['comm']])
    expect(overlapsBy.cva).toEqual([['spec']])
  })
  it('skips the CVA read when no lot is specialty', async () => {
    const { db, overlapsBy } = typedDb({})
    await loadCardTables(db, ['comm'])
    expect(overlapsBy.cva).toBeUndefined()
    expect(overlapsBy.regular).toEqual([['comm']])
  })
  it('skips the regular read when every lot is specialty', async () => {
    cvaSampleIds.mockResolvedValue(new Set(['spec']))
    const { db, overlapsBy } = typedDb({})
    await loadCardTables(db, ['spec'])
    expect(overlapsBy.regular).toBeUndefined()
  })
  it('throws when the specialty check fails', async () => {
    cvaSampleIds.mockRejectedValue(new Error('scope'))
    const { db } = typedDb({})
    await expect(loadCardTables(db, ['a'])).rejects.toThrow('scope')
  })
})

describe('sortCardsByTable', () => {
  it('sorts by table, oldest table first, then number; cards without a table follow in their order', () => {
    const t = new Map([
      ['a', { id: 'T2', date: '2026-12-20', number: 1 }],
      ['b', { id: 'T1', date: '2026-12-01', number: 2 }],
      ['c', { id: 'T1', date: '2026-12-01', number: 1 }],
    ])
    const cards = [{ sample_id: 'x' }, { sample_id: 'a' }, { sample_id: 'b' }, { sample_id: 'y' }, { sample_id: 'c' }]
    expect(sortCardsByTable(cards, t).map(c => c.sample_id)).toEqual(['c', 'b', 'a', 'x', 'y'])
  })
})

describe('tableCount', () => {
  it('counts distinct tables among the lots', () => {
    const t = new Map([
      ['a', { id: 'T1', date: null, number: 1 }],
      ['b', { id: 'T1', date: null, number: 2 }],
      ['c', { id: 'T2', date: null, number: 1 }],
    ])
    expect(tableCount(t, ['a', 'b'])).toBe(1)
    expect(tableCount(t, ['a', 'b', 'c', 'nope'])).toBe(2)
  })
})
