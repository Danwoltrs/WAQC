import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * The grading queue has no membership of its own: /grading lists whatever this
 * route returns, and the route walked COMMODITY sessions only. A specialty lot
 * is assigned onto a CVA roster instead, so it never reached the grading table
 * and nobody graded it. The grading surface asks for both protocols; the
 * cupping surface keeps specialty lots off the commodity attribute grid.
 */

const state = vi.hoisted(() => ({ db: null as any }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => state.db }))
// The route builds its service-role client at import time, before a test seeds
// the fake, so delegate per call (same pattern as cva/session/route.test.ts).
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (table: string) => state.db.from(table) }),
}))
const spec = vi.hoisted(() => ({ resolveSampleSpec: vi.fn(), resolveSampleSpecs: vi.fn() }))
vi.mock('@/lib/quality-spec/resolve', () => spec)

const preCert = vi.hoisted(() => ({ preCertificateLockedIds: vi.fn(async (_db: unknown, _ids: string[]) => new Set<string>()) }))
vi.mock('@/lib/pre-certificate-lock', () => preCert)

const waiting = vi.hoisted(() => ({ loadWaitingCvaSessionId: vi.fn(async (..._a: any[]): Promise<string | null> => null) }))
vi.mock('@/lib/cupping/waiting-cva-session', () => waiting)

import { GET } from './route'

type Row = Record<string, any>

/**
 * A tiny in-memory PostgREST: records the filter chain and applies it to the
 * seeded rows when awaited, so the test asserts on what the route ASKED for
 * rather than on which mock it happened to call.
 */
function fakeDb(tables: Record<string, Row[]>, me: string, opts: { failOverlaps?: boolean } = {}) {
  const client: any = {
    auth: { getUser: async () => ({ data: { user: { id: me } }, error: null }) },
    from(table: string) {
      const calls: Array<[string, any[]]> = []
      const run = () => {
        let rows = [...(tables[table] ?? [])]
        for (const [op, args] of calls) {
          if (op === 'eq') rows = rows.filter((r) => r[args[0]] === args[1])
          if (op === 'neq') rows = rows.filter((r) => r[args[0]] !== args[1])
          if (op === 'in') rows = rows.filter((r) => (args[1] as any[]).includes(r[args[0]]))
          if (op === 'is') rows = rows.filter((r) => (r[args[0]] ?? null) === args[1])
          if (op === 'overlaps') rows = rows.filter((r) => (r[args[0]] ?? []).some((id: string) => (args[1] as string[]).includes(id)))
          if (op === 'filter' && args[1] === 'cs') {
            const needle = JSON.parse(args[2]) as string[]
            rows = rows.filter((r) => needle.every((n) => (r[args[0]] ?? []).includes(n)))
          }
        }
        return rows
      }
      const chain: any = {
        then(resolve: (v: any) => void) {
          if (opts.failOverlaps && calls.some(([op]) => op === 'overlaps')) {
            resolve({ data: null, error: { message: 'boom' } })
            return
          }
          resolve({ data: run(), error: null })
        },
        single: async () => ({ data: run()[0] ?? null, error: run()[0] ? null : { message: 'none' } }),
      }
      for (const op of ['select', 'eq', 'neq', 'in', 'is', 'filter', 'overlaps', 'or', 'order', 'limit']) {
        chain[op] = (...args: any[]) => { calls.push([op, args]); return chain }
      }
      return chain
    },
  }
  return client
}

const get = (query: string) =>
  GET(new NextRequest(`http://localhost/api/cupping/my-samples${query}`))

const commoditySession = {
  id: 'sess-commodity', session_type: 'regular', status: 'active',
  sample_ids: ['lot-commodity'], cupper_ids: ['me'],
}
const roster = {
  id: 'sess-roster', session_type: 'cva', status: 'setup',
  sample_ids: ['lot-specialty'], cupper_ids: ['me'],
}
const lots = [
  { id: 'lot-commodity', tracking_number: 'SAN-1', workflow_stage: 'analysis', deleted_at: null, lab_source_sample_id: null, created_at: '2026-09-16T10:00:00Z' },
  { id: 'lot-specialty', tracking_number: 'SAN-2', workflow_stage: 'analysis', deleted_at: null, lab_source_sample_id: null, created_at: '2026-09-16T11:00:00Z' },
]
const seed = (sessions: Row[]) => ({
  profiles: [{ id: 'me', qc_role: 'cupper', laboratory_id: 'lab-1' }],
  cupping_sessions: sessions,
  samples: lots,
  cupping_scores: [],
})

const trackingNumbers = async (res: Response) =>
  ((await res.json()).samples ?? []).map((s: any) => s.tracking_number)

describe('GET /api/cupping/my-samples', () => {
  beforeEach(() => {
    spec.resolveSampleSpecs.mockReset().mockResolvedValue(new Map())
    preCert.preCertificateLockedIds.mockReset().mockResolvedValue(new Set())
    waiting.loadWaitingCvaSessionId.mockReset().mockResolvedValue(null)
  })

  describe('specialty_session_id', () => {
    it('reports the waiting specialty session, even with no commodity sessions', async () => {
      waiting.loadWaitingCvaSessionId.mockResolvedValue('s1')
      state.db = fakeDb(seed([]), 'me')
      const body = await (await get('?include_completed=true')).json()
      expect(body.samples).toEqual([])
      expect(body.specialty_session_id).toBe('s1')
    })

    it('skips the specialty read on the grading surface', async () => {
      waiting.loadWaitingCvaSessionId.mockResolvedValue('s1')
      state.db = fakeDb(seed([commoditySession]), 'me')
      const body = await (await get('?include_completed=true&surface=grading')).json()
      expect(waiting.loadWaitingCvaSessionId).not.toHaveBeenCalled()
      expect(body.specialty_session_id).toBeNull()
    })

    it('a failed specialty read does not fail the queue', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      waiting.loadWaitingCvaSessionId.mockRejectedValue(new Error('boom'))
      state.db = fakeDb(seed([commoditySession]), 'me')
      const res = await get('?include_completed=true')
      expect(res.status).toBe(200)
      expect((await res.json()).specialty_session_id).toBeNull()
      expect(log).toHaveBeenCalled()
      log.mockRestore()
    })
  })

  it('the grading surface lists a specialty lot that sits only on the caller\'s CVA roster', async () => {
    state.db = fakeDb(seed([commoditySession, roster]), 'me')
    expect(await trackingNumbers(await get('?include_completed=true&surface=grading'))).toEqual(['SAN-1', 'SAN-2'])
  })

  it('the grading surface still lists the roster lot when the caller has no commodity session at all', async () => {
    state.db = fakeDb(seed([roster]), 'me')
    expect(await trackingNumbers(await get('?include_completed=true&surface=grading'))).toEqual(['SAN-2'])
  })

  it('the cupping surface keeps specialty lots off the commodity grid', async () => {
    state.db = fakeDb(seed([commoditySession, roster]), 'me')
    expect(await trackingNumbers(await get('?include_completed=true'))).toEqual(['SAN-1'])
  })

  it('a roster the caller is not on contributes nothing to their grading queue', async () => {
    state.db = fakeDb(seed([commoditySession, { ...roster, cupper_ids: ['someone-else'] }]), 'me')
    expect(await trackingNumbers(await get('?include_completed=true&surface=grading'))).toEqual(['SAN-1'])
  })

  describe('card_table', () => {
    const tableSessions = () => [
      { id: 's1', session_type: 'regular', status: 'active', session_date: '2026-12-01', sample_ids: ['other', 'lot-commodity'], cupper_ids: ['me'] },
      { id: 's2', session_type: 'regular', status: 'review', session_date: '2026-12-20', sample_ids: ['lot-commodity'], cupper_ids: ['someone-else'] },
      { id: 'cva1', session_type: 'cva', status: 'setup', session_date: '2026-12-30', sample_ids: ['lot-commodity'], cupper_ids: ['someone-else'] },
    ]

    it('hands each lot its card table, from the newest commodity session holding it even when the caller is not on it', async () => {
      state.db = fakeDb(seed(tableSessions()), 'me')
      const body = await (await get('?include_completed=true')).json()
      expect(body.samples.find((s: any) => s.id === 'lot-commodity').card_table)
        .toEqual({ id: 's2', date: '2026-12-20', number: 1 })
    })

    it('answers 500 when the card-table read fails, rather than lots without their numbers', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      state.db = fakeDb(seed(tableSessions()), 'me', { failOverlaps: true })
      const res = await get('?include_completed=true')
      log.mockRestore()
      expect(res.status).toBe(500)
      expect((await res.json()).error).toBe('Failed to load cupping tables')
    })

    it('the grading surface does not read card tables', async () => {
      // Failing the overlaps read would turn any such read into a 500.
      state.db = fakeDb(seed(tableSessions()), 'me', { failOverlaps: true })
      const res = await get('?include_completed=true&surface=grading')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.samples.length).toBeGreaterThan(0)
      expect(body.samples.every((s: any) => s.card_table === null)).toBe(true)
    })
  })

  describe('score_lock', () => {
    const both = () => ({
      ...seed([{ ...commoditySession, sample_ids: ['lot-commodity', 'lot-specialty'] }]),
      samples: [{ ...lots[0], locked: true, scanned_at: '2026-12-01T00:00:00Z' }, lots[1]],
    })
    const byId = async (res: Response) =>
      Object.fromEntries(((await res.json()).samples as any[]).map((s) => [s.id, s.score_lock]))

    it('hands each lot its score lock', async () => {
      state.db = fakeDb(both(), 'me')
      const locks = await byId(await get('?include_completed=true&surface=grading'))
      expect(locks['lot-commodity'].locked).toBe(true)
      expect(locks['lot-specialty']).toEqual({ locked: false, message: null })
    })

    it('locks a lot whose contract group holds a pre-certificate', async () => {
      preCert.preCertificateLockedIds.mockResolvedValue(new Set(['lot-commodity']))
      state.db = fakeDb(seed([commoditySession]), 'me')
      const locks = await byId(await get('?include_completed=true'))
      expect(locks['lot-commodity'].locked).toBe(true)
    })

    it('asks for pre-certificates once, for the whole queue', async () => {
      state.db = fakeDb(both(), 'me')
      await get('?include_completed=true')
      expect(preCert.preCertificateLockedIds).toHaveBeenCalledTimes(1)
      expect([...preCert.preCertificateLockedIds.mock.calls[0][1]].sort()).toEqual(['lot-commodity', 'lot-specialty'])
    })

    // The grading page never saves cupping scores: it gets the content lock
    // only, without the pre-certificate reads.
    it('the grading surface does not ask for pre-certificates', async () => {
      preCert.preCertificateLockedIds.mockResolvedValue(new Set(['lot-specialty']))
      state.db = fakeDb(both(), 'me')
      const locks = await byId(await get('?include_completed=true&surface=grading'))
      expect(preCert.preCertificateLockedIds).not.toHaveBeenCalled()
      expect(locks['lot-commodity'].locked).toBe(true)
      expect(locks['lot-specialty']).toEqual({ locked: false, message: null })
    })
  })

  // Each queue drops a lot once ITS half is finalized; certifying takes both.
  const twoLots = (stage: string) => ({
    ...seed([{ ...commoditySession, sample_ids: ['lot-commodity', 'lot-specialty'] }]),
    samples: [lots[0], { ...lots[1], workflow_stage: stage }],
  })

  it('the cupping surface drops a lot whose cupping is finalized, grading or not', async () => {
    state.db = fakeDb(twoLots('review'), 'me')
    expect(await trackingNumbers(await get('?include_completed=true'))).toEqual(['SAN-1'])
  })

  it('the grading surface keeps a lot whose cupping is finalized until its grading is', async () => {
    state.db = fakeDb({ ...twoLots('review'), quality_assessments: [
      { sample_id: 'lot-specialty', grading_finalized_at: null, green_bean_data: { screen_sizes: { '16': 45 } } },
    ] }, 'me')
    expect(await trackingNumbers(await get('?include_completed=true&surface=grading'))).toEqual(['SAN-1', 'SAN-2'])
  })

  it('the grading surface drops a lot whose grading is finalized', async () => {
    state.db = fakeDb({ ...twoLots('analysis'), quality_assessments: [
      { sample_id: 'lot-commodity', grading_finalized_at: '2026-10-06T10:00:00Z' },
    ] }, 'me')
    expect(await trackingNumbers(await get('?include_completed=true&surface=grading'))).toEqual(['SAN-2'])
  })

  // Review + finalized grading means the certificate step failed (a finalized
  // grading on a Review lot certifies it at once). Dropping it left the lot in
  // no queue at all; it stays so Finalize grading can be run again.
  it('the grading surface keeps a Review lot whose grading is finalized but which was never decided', async () => {
    state.db = fakeDb({ ...twoLots('review'), quality_assessments: [
      { sample_id: 'lot-specialty', grading_finalized_at: '2026-10-07T10:00:00Z' },
    ] }, 'me')
    expect(await trackingNumbers(await get('?include_completed=true&surface=grading'))).toEqual(['SAN-1', 'SAN-2'])
  })

  // The grading and cupping pages judge a lot by `quality_spec`: it must be
  // the lot's spec VERSION (pinned, else in force on its contract date), never
  // the live client quality, which a later spec change would rewrite.
  describe('quality_spec', () => {
    const resolved = {
      id: 'cq-1', custom_name: 'Fine Cup', quality_code: 'FC', template_id: 'tpl-1',
      cups_per_sample: 3, discrepancy_threshold: 0.5,
      custom_parameters: { cupping_attributes: [{ attribute: 'Body', scale: { type: 'numeric', increment: 1 } }] },
      template: {
        id: 'tpl-1', name: 'Brazil Fine Cup', name_en: 'Fine Cup EN', description: null,
        parameters: { moisture: { max: 12.5 } }, methodology: 'commodity',
      },
      version: { id: 'ver-1', versionNo: 1, effectiveFrom: '2026-01-01', pinned: true },
    }
    const specLots = () => ({
      ...seed([{ ...commoditySession, sample_ids: ['lot-commodity', 'lot-specialty'] }]),
      samples: [
        { ...lots[0], quality_spec_id: 'cq-1' },
        { ...lots[1], quality_spec_id: null },
      ],
      // A live row that disagrees with the version: it must not be read.
      client_qualities: [{ id: 'cq-1', custom_name: 'LIVE', cups_per_sample: 9, custom_parameters: {} }],
    })

    it('comes from the resolver, in the shape the grading and cupping pages read', async () => {
      spec.resolveSampleSpecs.mockResolvedValue(new Map([['lot-commodity', resolved]]))
      state.db = fakeDb(specLots(), 'me')
      const body = await (await get('?include_completed=true')).json()
      const lot = body.samples.find((s: any) => s.id === 'lot-commodity')
      expect(lot.quality_spec).toEqual({
        id: 'cq-1',
        custom_name: 'Fine Cup',
        template_id: 'tpl-1',
        cups_per_sample: 3,
        custom_parameters: resolved.custom_parameters,
        template: { id: 'tpl-1', name_en: 'Fine Cup EN', parameters: { moisture: { max: 12.5 } } },
      })
      expect(body.samples.find((s: any) => s.id === 'lot-specialty').quality_spec).toBeNull()
    })

    it('resolves the whole queue in one call, without pinning', async () => {
      state.db = fakeDb(specLots(), 'me')
      await get('?include_completed=true')
      expect(spec.resolveSampleSpecs).toHaveBeenCalledTimes(1)
      const [ids, opts] = spec.resolveSampleSpecs.mock.calls[0]
      expect([...ids].sort()).toEqual(['lot-commodity', 'lot-specialty'])
      expect(opts?.pin).toBeFalsy()
      expect(spec.resolveSampleSpec).not.toHaveBeenCalled()
    })

    it('keeps a null template null', async () => {
      spec.resolveSampleSpecs.mockResolvedValue(new Map([['lot-commodity', { ...resolved, template: null }]]))
      state.db = fakeDb(specLots(), 'me')
      const body = await (await get('?include_completed=true')).json()
      expect(body.samples.find((s: any) => s.id === 'lot-commodity').quality_spec.template).toBeNull()
    })

    it('answers 500 when the spec read fails, rather than a queue without limits', async () => {
      spec.resolveSampleSpecs.mockRejectedValue(new Error('boom'))
      state.db = fakeDb(specLots(), 'me')
      expect((await get('?include_completed=true')).status).toBe(500)
    })
  })
})
