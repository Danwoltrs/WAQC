import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ user: null as any, admin: null as any }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => state.user }))
// The route builds its service-role client at import time: delegate per call.
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (table: string) => state.admin.from(table) }),
}))

import { GET } from './route'

type Row = Record<string, any>

/** In-memory PostgREST: records the chain, applies it when awaited. */
function fakeDb(tables: Record<string, Row[]>, opts: { failOverlaps?: boolean; failTable?: string } = {}) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: 'me' } }, error: null }) },
    from(table: string) {
      const calls: Array<[string, any[]]> = []
      const chain: any = {
        then(resolve: (v: any) => void) {
          if (opts.failTable === table || opts.failOverlaps && calls.some(([op]) => op === 'overlaps')) {
            resolve({ data: null, error: { message: 'boom' } })
            return
          }
          let rows = [...(tables[table] ?? [])]
          for (const [op, args] of calls) {
            if (op === 'eq') rows = rows.filter((r) => r[args[0]] === args[1])
            if (op === 'neq') rows = rows.filter((r) => r[args[0]] !== args[1])
            if (op === 'in') rows = rows.filter((r) => (args[1] as any[]).includes(r[args[0]]))
            if (op === 'overlaps') rows = rows.filter((r) => (r[args[0]] ?? []).some((id: string) => (args[1] as string[]).includes(id)))
          }
          resolve({ data: rows, error: null })
        },
      }
      for (const op of ['select', 'eq', 'neq', 'in', 'overlaps', 'order']) {
        chain[op] = (...args: any[]) => { calls.push([op, args]); return chain }
      }
      return chain
    },
  }
}

const get = (query: string) =>
  GET(new NextRequest(`http://localhost/api/cupping/session-cuppers${query}`))

const profiles = [{ id: 'c1', full_name: 'Ana', email: 'ana@example.com' }]
const roster = {
  id: 's1', session_type: 'regular', status: 'active', session_date: '2026-12-21',
  sample_ids: ['lot1', 'lot2'], cupper_ids: ['c1'], guest_cuppers: [], created_at: '2026-12-21',
}

const readable = [{ id: 'lot1' }, { id: 'lot2' }]

describe('GET /api/cupping/session-cuppers', () => {
  beforeEach(() => {
    state.user = null
    state.admin = null
  })

  it("returns each lot's card table next to the cuppers", async () => {
    const db = fakeDb({ cupping_sessions: [roster], profiles, samples: readable })
    state.user = db
    state.admin = db
    const body = await (await get('?sample_ids=lot2')).json()
    expect(body.cuppers).toEqual(profiles)
    expect(body.tables).toEqual({ lot2: { id: 's1', date: '2026-12-21', number: 2 } })
    expect(body.tables_error).toBeUndefined()
  })

  it('returns tables even when no roster session matches the lots', async () => {
    // The user client sees no sessions (RLS); the service-role client does.
    state.user = fakeDb({ cupping_sessions: [], profiles, samples: readable })
    state.admin = fakeDb({ cupping_sessions: [roster] })
    const body = await (await get('?sample_ids=lot1')).json()
    expect(body.cuppers).toEqual([])
    expect(body.tables).toEqual({ lot1: { id: 's1', date: '2026-12-21', number: 1 } })
  })

  it('still returns the cuppers and flags tables_error when the table read fails', async () => {
    state.user = fakeDb({ cupping_sessions: [roster], profiles, samples: readable })
    state.admin = fakeDb({ cupping_sessions: [roster] }, { failOverlaps: true })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await get('?sample_ids=lot1')
    log.mockRestore()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.cuppers).toEqual(profiles)
    expect(body.tables).toEqual({})
    expect(body.tables_error).toBe(true)
  })

  it('reads tables only for lots the caller can read', async () => {
    state.user = fakeDb({ cupping_sessions: [], profiles, samples: [{ id: 'lot1' }] })
    state.admin = fakeDb({ cupping_sessions: [roster] })
    const body = await (await get('?sample_ids=lot1&sample_ids=lot2&sample_ids=lot1')).json()
    expect(body.tables).toEqual({ lot1: { id: 's1', date: '2026-12-21', number: 1 } })
    expect(body.tables_error).toBeUndefined()
  })

  it('flags tables_error when the readable-lots read fails', async () => {
    state.user = fakeDb({ cupping_sessions: [roster], profiles, samples: readable }, { failTable: 'samples' })
    state.admin = fakeDb({ cupping_sessions: [roster] })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const body = await (await get('?sample_ids=lot1')).json()
    log.mockRestore()
    expect(body.tables).toEqual({})
    expect(body.tables_error).toBe(true)
  })

  it('answers empty tables when no sample ids are given', async () => {
    state.user = fakeDb({})
    const body = await (await get('')).json()
    expect(body).toEqual({ cuppers: [], guests: [], tables: {} })
  })
})
