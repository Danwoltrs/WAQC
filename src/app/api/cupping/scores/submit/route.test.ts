import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * The write gate for read-back cards. The body comes from the client, so a
 * specialty lot can arrive here however it was identified. Saved, it became
 * commodity rows on the lot plus a handwritten session, and the OCR lock then
 * closed the CVA screen for good. A specialty card is refused before anything
 * is written for it; the commodity cards in the same batch still save.
 */

// Hex letters in each id, so an upper-case copy differs from the stored one.
const SPEC = 'aaaaaaaa-1111-4111-8111-111111111111'
const COM = 'cccccccc-3333-4333-8333-333333333333'
const CUPPER = '44444444-4444-4444-8444-444444444444'

const state = vi.hoisted(() => ({ db: null as any, admin: null as any }))
const ADMIN = vi.hoisted(() => ({
  tag: 'service-role',
  from: (table: string) => state.admin.from(table),
}))

vi.mock('@/lib/supabase-server', () => ({ createClient: async () => state.db }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ADMIN }))

const scope = vi.hoisted(() => ({ cvaSampleIds: vi.fn() }))
vi.mock('@/lib/cupping-protocol-scope', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/cupping-protocol-scope')>()),
  cvaSampleIds: scope.cvaSampleIds,
}))

const lotSpec = vi.hoisted(() => ({ pinLotSpec: vi.fn(async () => {}) }))
vi.mock('@/lib/quality-spec/lot-spec', () => lotSpec)
vi.mock('@/lib/certificate-storage', () => ({ invalidateCertificatePdf: async () => {} }))
vi.mock('@/lib/queries/cupping-assignments', () => ({
  getPendingSamplesForCupper: async () => ({ pending_count: 1 }),
}))

import { POST } from './route'

type Write = { table: string; op: string; values: any }

/** Answers every read the route makes and records every write. */
function fakeDb() {
  const writes: Write[] = []
  return {
    writes,
    auth: { getUser: async () => ({ data: { user: { id: 'me' } }, error: null }) },
    from(table: string) {
      let pending: Write | null = null
      const filters: Record<string, unknown> = {}
      const result = () => {
        if (pending?.table === 'cupping_sessions') return { data: { id: 'new-session' }, error: null }
        if (pending?.table === 'cupping_scores') {
          return { data: (pending.values as any[]).map((_, i) => ({ id: `score-${i}` })), error: null }
        }
        if (table === 'samples') return { data: { id: filters.id, laboratory_id: 'lab-1' }, error: null }
        if (table === 'cupping_scores') return { data: [], error: null }
        return { data: null, error: null }
      }
      const chain: any = {
        single: async () => result(),
        maybeSingle: async () => result(),
        then: (resolve: (v: any) => void) => resolve(result()),
        eq: (col: string, value: unknown) => { filters[col] = value; return chain },
      }
      for (const op of ['select', 'is', 'ilike', 'limit', 'contains', 'in']) chain[op] = () => chain
      for (const op of ['insert', 'update', 'upsert', 'delete']) {
        chain[op] = (values: any) => { pending = { table, op, values }; writes.push(pending); return chain }
      }
      return chain
    },
  }
}

const card = (sampleId: string) => ({
  sample_id: sampleId,
  cupper_scores: [{ cupper_name: 'Ana', cupper_id: CUPPER, scores: { Flavor: 7.5 }, validated: true }],
  defects: { taints: [], faults: [] },
  confidence: 90,
})

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/cupping/scores/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))

const REFUSED = { sample_id: SPEC, success: false, error: 'Specialty lot: score it on the CVA screen.' }

describe('POST /api/cupping/scores/submit — specialty lots', () => {
  beforeEach(() => {
    state.db = fakeDb()
    state.admin = fakeDb()
    scope.cvaSampleIds.mockReset()
    lotSpec.pinLotSpec.mockClear()
  })

  it('refuses a specialty card: no session, no score rows, no lock', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set([SPEC]))
    const res = await post({ scores: [card(SPEC)], entryMethod: 'ocr' })
    const body = await res.json()
    expect(body.success).toBe(false)
    expect(body.results).toEqual([REFUSED])
    expect(state.db.writes).toEqual([])
    expect(state.admin.writes).toEqual([])
    expect(lotSpec.pinLotSpec).not.toHaveBeenCalled()
  })

  it('refuses a specialty card whatever the entry method', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set([SPEC]))
    const res = await post({ scores: [card(SPEC)] })
    expect((await res.json()).results).toEqual([REFUSED])
    expect(state.db.writes).toEqual([])
  })

  it('refuses a specialty card sent with an upper-case id, which Postgres would still match', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set([SPEC]))
    const res = await post({ scores: [card(SPEC.toUpperCase())], entryMethod: 'ocr' })
    expect((await res.json()).results).toEqual([REFUSED])
    expect(scope.cvaSampleIds).toHaveBeenCalledWith(ADMIN, [SPEC])
    expect(state.db.writes).toEqual([])
    expect(state.admin.writes).toEqual([])
    expect(lotSpec.pinLotSpec).not.toHaveBeenCalled()
  })

  it('refuses a card whose id is not a uuid, writing nothing', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set())
    const res = await post({ scores: [card('not-a-lot')], entryMethod: 'ocr' })
    expect((await res.json()).results).toEqual([{ sample_id: 'not-a-lot', success: false, error: 'Invalid sample id' }])
    expect(state.db.writes).toEqual([])
    expect(state.admin.writes).toEqual([])
  })

  it('saves a commodity card sent with an upper-case id under its canonical id', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set())
    const res = await post({ scores: [card(COM.toUpperCase())], entryMethod: 'ocr' })
    expect((await res.json()).results[0]).toMatchObject({ sample_id: COM, success: true })
    expect(state.db.writes.find((w: Write) => w.table === 'cupping_sessions').values.sample_ids).toEqual([COM])
    expect(state.db.writes.find((w: Write) => w.table === 'cupping_scores').values[0].sample_id).toBe(COM)
    expect(lotSpec.pinLotSpec).toHaveBeenCalledWith(COM)
  })

  it('still saves the commodity card in a mixed batch, with one check for all cards', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set([SPEC]))
    const res = await post({ scores: [card(SPEC), card(COM)], entryMethod: 'ocr' })
    const body = await res.json()

    expect(scope.cvaSampleIds).toHaveBeenCalledTimes(1)
    expect(scope.cvaSampleIds).toHaveBeenCalledWith(ADMIN, [SPEC, COM])
    expect(body.results[0]).toEqual(REFUSED)
    expect(body.results[1]).toMatchObject({ sample_id: COM, success: true, scores_created: 1 })

    const session = state.db.writes.find((w: Write) => w.table === 'cupping_sessions')
    expect(session.values.sample_ids).toEqual([COM])
    const scoreRows = state.db.writes.find((w: Write) => w.table === 'cupping_scores').values
    expect(scoreRows.map((r: any) => r.sample_id)).toEqual([COM])
    expect(state.admin.writes).toEqual([
      expect.objectContaining({ table: 'samples', op: 'update', values: expect.objectContaining({ locked: true }) }),
    ])
    expect(lotSpec.pinLotSpec).toHaveBeenCalledWith(COM)
    expect(lotSpec.pinLotSpec).not.toHaveBeenCalledWith(SPEC)
  })

  it('answers 500 and writes nothing when the check cannot be read', async () => {
    scope.cvaSampleIds.mockRejectedValue(new Error('cvaSampleIds: boom'))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await post({ scores: [card(SPEC), card(COM)], entryMethod: 'ocr' })
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
    expect(res.status).toBe(500)
    expect(state.db.writes).toEqual([])
    expect(state.admin.writes).toEqual([])
  })
})
