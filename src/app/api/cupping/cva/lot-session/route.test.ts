import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ db: null as any }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => state.db }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (table: string) => state.db.from(table) }),
}))

import { GET } from './route'

const LOT = '22222222-2222-4222-8222-222222222222'

function fakeDb(rows: any[], opts: { user?: boolean; fail?: boolean } = {}) {
  const calls: { op: string; args: any[] }[] = []
  const writes: string[] = []
  return {
    calls,
    writes,
    auth: { getUser: async () => ({ data: { user: opts.user === false ? null : { id: 'me' } }, error: null }) },
    from() {
      const chain: any = {
        then(resolve: (v: any) => void) {
          resolve(opts.fail ? { data: null, error: { message: 'boom' } } : { data: rows, error: null })
        },
      }
      for (const op of ['select', 'eq', 'contains']) chain[op] = (...args: any[]) => { calls.push({ op, args }); return chain }
      for (const op of ['insert', 'update', 'upsert', 'delete']) chain[op] = () => { writes.push(op); return chain }
      return chain
    },
  }
}

const get = (qs = `?lot=${LOT}`) => GET(new NextRequest(`http://localhost/api/cupping/cva/lot-session${qs}`))
const sessions = () => [
  { id: 'A', sample_ids: [LOT], cupper_ids: ['me'], session_date: '2026-12-10', created_at: '2026-12-10T08:00:00Z' },
  { id: 'B', sample_ids: [LOT], cupper_ids: ['me'], session_date: '2026-12-20', created_at: '2026-12-20T08:00:00Z' },
  { id: 'C', sample_ids: [LOT], cupper_ids: ['other'], session_date: '2026-12-21', created_at: '2026-12-21T08:00:00Z' },
]

describe('GET /api/cupping/cva/lot-session', () => {
  beforeEach(() => { state.db = fakeDb(sessions()) })

  it('401 when signed out', async () => {
    state.db = fakeDb(sessions(), { user: false })
    expect((await get()).status).toBe(401)
  })

  it('400 when lot is not a uuid', async () => {
    expect((await get('?lot=nope')).status).toBe(400)
    expect((await get('')).status).toBe(400)
  })

  it('answers the newest CVA session the caller is on', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ session_id: 'B' })
  })

  it('404 when the caller is on no CVA session holding the lot', async () => {
    state.db = fakeDb(sessions().filter((s) => s.id === 'C'))
    const res = await get()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not on a specialty list' })
  })

  it('500 when the read fails', async () => {
    state.db = fakeDb([], { fail: true })
    expect((await get()).status).toBe(500)
  })

  it('reads only cva sessions holding the lot', async () => {
    await get()
    expect(state.db.calls).toContainEqual({ op: 'eq', args: ['session_type', 'cva'] })
    expect(state.db.calls).toContainEqual({ op: 'contains', args: ['sample_ids', [LOT]] })
  })

  it('never writes', async () => {
    await get()
    expect(state.db.writes).toEqual([])
  })
})
