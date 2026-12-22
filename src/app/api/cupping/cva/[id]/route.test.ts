import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * GET /api/cupping/cva/[id] hands the specialty journey each lot's pass mark
 * (cva_min_score) and whether descriptors are required. Both travel with the
 * quality at the lot's spec VERSION (pinned, else in force on its contract
 * date), never the live template, which a later spec change would rewrite.
 */

const state = vi.hoisted(() => ({ db: null as any }))
vi.mock('@/lib/supabase-server', () => ({ createClient: async () => state.db }))
// The route builds its service-role client at import time, before a test seeds
// the fake, so delegate per call.
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (table: string) => state.db.from(table) }),
}))
const spec = vi.hoisted(() => ({ resolveSampleSpec: vi.fn(), resolveSampleSpecs: vi.fn() }))
vi.mock('@/lib/quality-spec/resolve', () => spec)

const lock = vi.hoisted(() => ({
  preCertificateLockedIds: vi.fn(async () => new Set<string>()),
  withPreCertificateLock: vi.fn(async (_db: any, _ids: any, l: any) => l),
}))
vi.mock('@/lib/pre-certificate-lock', () => lock)

import { GET, PUT } from './route'
import { SCORE_LOCK_PREFIX } from '@/lib/cupping/score-lock'
import { createEmptyAssessment } from '@/types/cva'

const SESSION_ID = '11111111-1111-4111-8111-111111111111'

/** Every chain resolves to the table's rows; single() to the first. */
function fakeDb(tables: Record<string, any[]>, failTables: string[] = []) {
  const read: string[] = []
  const writes: string[] = []
  return {
    read,
    writes,
    auth: { getUser: async () => ({ data: { user: { id: 'me' } }, error: null }) },
    from(table: string) {
      read.push(table)
      const rows = tables[table] ?? []
      const chain: any = {
        then(resolve: (v: any) => void) { resolve({ data: rows, error: null }) },
        maybeSingle: async () => failTables.includes(table) ? { data: null, error: { message: 'boom' } } : { data: rows[0] ?? null, error: null },
        single: async () => failTables.includes(table) ? { data: null, error: { message: 'boom' } } : ({ data: rows[0] ?? null, error: rows[0] ? null : { message: 'none' } }),
      }
      for (const op of ['select', 'eq', 'in', 'or', 'contains', 'order', 'limit']) chain[op] = () => chain
      for (const op of ['update', 'insert', 'delete']) chain[op] = () => { writes.push(`${table}.${op}`); return chain }
      return chain
    },
  }
}

const get = () =>
  GET(new NextRequest(`http://localhost/api/cupping/cva/${SESSION_ID}`), { params: Promise.resolve({ id: SESSION_ID }) })

const put = () =>
  PUT(
    new NextRequest(`http://localhost/api/cupping/cva/${SESSION_ID}`, {
      method: 'PUT',
      body: JSON.stringify({ sample_id: 'lot-1', assessment: createEmptyAssessment() }),
    }),
    { params: Promise.resolve({ id: SESSION_ID }) },
  )

const resolved = (template: Record<string, any> | null) => ({
  id: 'cq-1', custom_name: 'Specialty', quality_code: null, template_id: 'tpl-1',
  cups_per_sample: 5, discrepancy_threshold: null, custom_parameters: {},
  template: template && { id: 'tpl-1', name: 'CVA', name_en: null, description: null, parameters: {}, methodology: 'cva', ...template },
  version: { id: 'ver-1', versionNo: 1, effectiveFrom: '2026-01-01', pinned: true },
})

const tables = () => ({
  cupping_sessions: [{ id: SESSION_ID, sample_ids: ['lot-1', 'lot-2', 'lot-3'], cupper_ids: ['me'], session_type: 'cva', status: 'active' }],
  profiles: [{ id: 'me', is_master_cupper: true, qc_role: 'cupper' }],
  samples: [
    { id: 'lot-1', exporter_sample_number: 'EXP-1', quality_spec_id: 'cq-1', status: 'pending', lab_source_sample_id: null },
    { id: 'lot-2', exporter_sample_number: 'EXP-2', quality_spec_id: 'cq-1', status: 'pending', lab_source_sample_id: null },
    { id: 'lot-3', exporter_sample_number: 'EXP-3', quality_spec_id: null, status: 'pending', lab_source_sample_id: null },
  ],
  quality_assessments: [],
  cupping_scores: [],
  // The live rows say 70 and no descriptors: the version must win.
  client_qualities: [{ id: 'cq-1', template_id: 'tpl-1' }],
  quality_templates: [{ id: 'tpl-1', cva_min_score: 70, requires_descriptors: false }],
})

describe('GET /api/cupping/cva/[id]: pass marks', () => {
  beforeEach(() => {
    spec.resolveSampleSpec.mockReset()
    spec.resolveSampleSpecs.mockReset().mockResolvedValue(new Map([
      ['lot-1', resolved({ cva_min_score: 84, requires_descriptors: true })],
      // A sibling lot on the same quality pinned to an older version.
      ['lot-2', resolved({ cva_min_score: '80', requires_descriptors: false })],
    ]))
  })

  it("reads each lot's pass mark and descriptor rule from its spec version", async () => {
    state.db = fakeDb(tables())
    const res = await get()
    expect(res.status).toBe(200)
    const body = await res.json()
    const byId = new Map(body.samples.map((s: any) => [s.id, s]))
    expect(byId.get('lot-1')).toMatchObject({ min_score: 84, requires_descriptors: true })
    expect(byId.get('lot-2')).toMatchObject({ min_score: 80, requires_descriptors: false })
    expect(byId.get('lot-3')).toMatchObject({ min_score: null, requires_descriptors: false })
    expect(state.db.read).not.toContain('client_qualities')
    expect(state.db.read).not.toContain('quality_templates')
  })

  it('resolves the whole session in one call, without pinning', async () => {
    state.db = fakeDb(tables())
    await get()
    expect(spec.resolveSampleSpecs).toHaveBeenCalledTimes(1)
    const [ids, opts] = spec.resolveSampleSpecs.mock.calls[0]
    expect([...ids].sort()).toEqual(['lot-1', 'lot-2', 'lot-3'])
    expect(opts?.pin).toBeFalsy()
  })

  it('a quality without a template has no pass mark, as before', async () => {
    spec.resolveSampleSpecs.mockResolvedValue(new Map([['lot-1', resolved(null)]]))
    state.db = fakeDb(tables())
    const body = await (await get()).json()
    expect(body.samples.find((s: any) => s.id === 'lot-1')).toMatchObject({ min_score: null, requires_descriptors: false })
  })

  it('answers 500 when the spec read fails', async () => {
    spec.resolveSampleSpecs.mockRejectedValue(new Error('boom'))
    state.db = fakeDb(tables())
    expect((await get()).status).toBe(500)
  })

  it('never ships the lab number', async () => {
    const t = tables()
    t.samples = t.samples.map((s) => ({ ...s, tracking_number: 'SAN-00001/26' }))
    state.db = fakeDb(t)
    expect(JSON.stringify(await (await get()).json())).not.toContain('SAN-')
  })
})

describe('cva route: score lock', () => {
  const NOW = new Date('2026-12-22T12:00:00Z')
  const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString()
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    spec.resolveSampleSpecs.mockReset().mockResolvedValue(new Map())
    lock.preCertificateLockedIds.mockReset().mockResolvedValue(new Set(['lot-2']))
    // the real rule, passed through: a content lock stays, otherwise the pre-certificate answer
    lock.withPreCertificateLock.mockReset().mockImplementation(async (_db: any, _ids: any, l: any) => l)
  })
  afterEach(() => { vi.useRealTimers() })

  it("GET reports each lot's score lock", async () => {
    const t = tables()
    t.samples = [
      { ...t.samples[0], certificate_generated_at: daysAgo(10) },
      t.samples[1],
      t.samples[2],
    ] as any
    state.db = fakeDb(t)
    const body = await (await get()).json()
    const byId = new Map<string, any>(body.samples.map((s: any) => [s.id, s]))
    expect(byId.get('lot-1').score_lock.locked).toBe(true)
    expect(byId.get('lot-1').score_lock.message.startsWith(SCORE_LOCK_PREFIX)).toBe(true)
    expect(byId.get('lot-2').score_lock.locked).toBe(true)
    expect(byId.get('lot-3').score_lock).toEqual({ locked: false, message: null })
  })

  it('PUT refuses a locked lot with 423 and writes nothing', async () => {
    const t = tables()
    t.samples = [{ ...t.samples[0], certificate_generated_at: daysAgo(10) }] as any
    state.db = fakeDb(t)
    const res = await put()
    expect(res.status).toBe(423)
    expect((await res.json()).error.startsWith(SCORE_LOCK_PREFIX)).toBe(true)
    expect(state.db.writes).toEqual([])
  })

  it('PUT refuses a lot under a pre-certificate', async () => {
    lock.withPreCertificateLock.mockResolvedValue({ contentLocked: true, reason: 'locked_pre_certificate', lockExpiresAt: null, message: 'A pre-certificate exists.' })
    state.db = fakeDb(tables())
    const res = await put()
    expect(res.status).toBe(423)
    expect((await res.json()).error).toBe(`${SCORE_LOCK_PREFIX} A pre-certificate exists.`)
    expect(state.db.writes).toEqual([])
  })

  it('PUT answers 500 and writes nothing when the lock read fails', async () => {
    state.db = fakeDb(tables(), ['samples'])
    const res = await put()
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Could not check the lot lock')
    expect(state.db.writes).toEqual([])
  })

  it('PUT answers 404 and writes nothing when the lot has no row', async () => {
    const t = tables()
    t.samples = []
    state.db = fakeDb(t)
    const res = await put()
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('Sample not found')
    expect(state.db.writes).toEqual([])
  })

  it('PUT saves an open lot as before', async () => {
    state.db = fakeDb(tables())
    const res = await put()
    expect(res.status).toBe(200)
    expect((await res.json()).ok).toBe(true)
    expect(state.db.writes).toContain('cupping_scores.insert')
  })
})
