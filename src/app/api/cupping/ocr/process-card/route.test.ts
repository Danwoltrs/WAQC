import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * Every Affective paper form carries the lot link QR, so the card scanner can
 * identify a SPECIALTY lot. Its scores belong on the CVA screen: read here, the
 * form's boxes became commodity rows on the lot and the OCR lock then shut the
 * CVA screen for good. The route refuses a specialty lot right after it is
 * identified (by QR or by the header-text fallback), before any score read.
 */

const LOT = '22222222-2222-4222-8222-222222222222'

const state = vi.hoisted(() => ({ db: null as any, qr: null as string | null }))
const ADMIN = vi.hoisted(() => ({ tag: 'service-role' }))

vi.mock('@/lib/supabase-server', () => ({ createClient: async () => state.db }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ADMIN }))

const scope = vi.hoisted(() => ({ cvaSampleIds: vi.fn() }))
vi.mock('@/lib/cupping-protocol-scope', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/cupping-protocol-scope')>()),
  cvaSampleIds: scope.cvaSampleIds,
}))

const gemini = vi.hoisted(() => ({ generateWithFallback: vi.fn() }))
vi.mock('@/lib/gemini', () => gemini)

vi.mock('@/lib/quality-spec/resolve', () => ({ resolveSampleSpecs: async () => new Map() }))

// The QR read: sharp hands jsQR a bitmap, jsQR answers whatever the test sets.
vi.mock('sharp', () => {
  const chain: any = {}
  for (const op of ['raw', 'ensureAlpha', 'grayscale', 'normalize', 'sharpen', 'modulate', 'linear', 'resize', 'threshold']) {
    chain[op] = () => chain
  }
  chain.toBuffer = async () => ({ data: Buffer.alloc(4), info: { width: 1, height: 1 } })
  return { default: () => chain }
})
vi.mock('jsqr', () => ({ default: () => (state.qr ? { data: state.qr } : null) }))

import { POST } from './route'

const SAMPLE = {
  id: LOT,
  sample_type: 'pss',
  exporter_sample_number: 'PSS 5149/26',
  ico_number: null,
  container_nr: null,
  quality_spec: null,
}

function fakeDb() {
  return {
    auth: { getUser: async () => ({ data: { user: { id: 'me' } }, error: null }) },
    from(table: string) {
      const row = table === 'samples' ? SAMPLE : null
      const chain: any = {
        single: async () => ({ data: row, error: row ? null : { message: 'none' } }),
        maybeSingle: async () => ({ data: row, error: null }),
        then: (resolve: (v: any) => void) => resolve({ data: row ? [row] : [], error: null }),
      }
      for (const op of ['select', 'eq', 'neq', 'in', 'is', 'or', 'contains', 'order', 'limit']) {
        chain[op] = () => chain
      }
      return chain
    },
  }
}

const post = () =>
  POST(new NextRequest('http://localhost/api/cupping/ocr/process-card', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ image_url: 'https://storage.example/card.jpg' }),
  }))

const labels = () => gemini.generateWithFallback.mock.calls.map((c) => c[2]?.label)

describe('POST /api/cupping/ocr/process-card — specialty lots', () => {
  beforeEach(() => {
    state.db = fakeDb()
    state.qr = `https://qc.example/cupping?lot=${LOT}`
    scope.cvaSampleIds.mockReset()
    gemini.generateWithFallback.mockReset()
    gemini.generateWithFallback.mockImplementation(async (_key: string, _parts: unknown, opts: { label: string }) =>
      opts.label === 'cupping card number'
        ? { text: 'PSS 5149/26', model: 'test' }
        : { text: '{"cuppers":[],"taints":[],"faults":[],"confidence":90}', model: 'test' })
    vi.stubEnv('GEMINI_API_KEY', 'test-key')
    vi.stubEnv('GOOGLE_VISION_API_KEY', '')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('answers 422 for a specialty lot and never asks Gemini for its scores', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set([LOT]))
    const res = await post()
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'Specialty lot: score it on the CVA screen.' })
    expect(gemini.generateWithFallback).not.toHaveBeenCalled()
  })

  it('checks the lot with the service-role client, so a hidden quality cannot read as commodity', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set([LOT]))
    await post()
    expect(scope.cvaSampleIds).toHaveBeenCalledWith(ADMIN, [LOT])
  })

  it('fails closed with 503 when the check cannot be read', async () => {
    scope.cvaSampleIds.mockRejectedValue(new Error('cvaSampleIds: boom'))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await post()
    expect(logged).toHaveBeenCalled()
    logged.mockRestore()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Could not check the lot' })
    expect(gemini.generateWithFallback).not.toHaveBeenCalled()
  })

  it('refuses a specialty lot found by the header-text fallback before reading scores', async () => {
    state.qr = null
    scope.cvaSampleIds.mockResolvedValue(new Set([LOT]))
    const res = await post()
    expect(res.status).toBe(422)
    expect(labels()).toEqual(['cupping card number'])
  })

  it('still reads a commodity lot', async () => {
    scope.cvaSampleIds.mockResolvedValue(new Set())
    const res = await post()
    expect(res.status).toBe(200)
    expect(labels()).toEqual(['cupping card scores'])
  })
})
