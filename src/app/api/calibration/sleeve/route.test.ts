import { NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  staff: true,
  models: [] as string[],
  answers: {} as Record<string, string | Error>,
}))

vi.mock('@/lib/calibration/server', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/server')>()),
  requireStaff: async () => (h.staff ? { userId: 'u1', name: 'Staff', laboratoryId: null } : NextResponse.json({ error: 'Forbidden' }, { status: 403 })),
}))

vi.mock('@google/generative-ai', async (orig) => ({
  ...(await orig<typeof import('@google/generative-ai')>()),
  GoogleGenerativeAI: class {
    getGenerativeModel({ model }: { model: string }) {
      return {
        generateContent: async () => {
          h.models.push(model)
          const a = h.answers[model] ?? Object.assign(new Error(`models/${model} is not found`), { status: 404 })
          if (a instanceof Error) throw a
          return { response: { text: () => a } }
        },
      }
    }
  },
}))

import { POST } from './route'

// 1×1 transparent PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const call = (body: unknown) =>
  POST(new Request('http://x/api/calibration/sleeve', { method: 'POST', body: JSON.stringify(body) }) as never)

describe('POST /api/calibration/sleeve', () => {
  beforeEach(() => {
    h.staff = true
    h.models = []
    h.answers = {}
    vi.stubEnv('GEMINI_API_KEY', 'key')
    vi.stubEnv('GEMINI_SLEEVE_MODEL', '')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('reads the sleeve with the first model the key reaches', async () => {
    h.answers['gemini-2.5-flash'] = JSON.stringify({ name: 'Cerrado NY2', process: 'cereja descascado', varieties: ['catuai amarelo'], unsure: ['process'], text: 'CERRADO' })
    const res = await call({ images: [{ data: PNG, type: 'image/png' }] })
    expect(res.status).toBe(200)
    expect(h.models).toEqual(['gemini-flash-latest', 'gemini-2.5-flash'])
    expect(await res.json()).toEqual({
      fields: { name: 'Cerrado NY2', process: 'Pulped natural', variety: 'Yellow Catuaí' },
      unsure: ['process'],
      text: 'CERRADO',
      model: 'gemini-2.5-flash',
    })
  })

  it('tries GEMINI_SLEEVE_MODEL first', async () => {
    vi.stubEnv('GEMINI_SLEEVE_MODEL', 'gemini-x')
    h.answers['gemini-x'] = '```json\n{"text":"x"}\n```'
    const res = await call({ images: [{ data: `data:image/png;base64,${PNG}`, type: 'image/png' }] })
    expect(res.status).toBe(200)
    expect(h.models).toEqual(['gemini-x'])
  })

  it('says so when the model fails or answers nonsense', async () => {
    h.answers['gemini-flash-latest'] = new Error('quota exceeded')
    expect((await call({ images: [{ data: PNG, type: 'image/png' }] })).status).toBe(502)
    h.answers['gemini-flash-latest'] = 'not json'
    expect((await call({ images: [{ data: PNG, type: 'image/png' }] })).status).toBe(502)
  })

  it('needs staff, photos and a key', async () => {
    expect((await call({ images: [] })).status).toBe(400)
    expect((await call({ images: [{ data: PNG, type: 'application/pdf' }] })).status).toBe(400)
    expect((await call({ images: Array(5).fill({ data: PNG, type: 'image/png' }) })).status).toBe(400)
    vi.stubEnv('GEMINI_API_KEY', '')
    expect((await call({ images: [{ data: PNG, type: 'image/png' }] })).status).toBe(503)
    h.staff = false
    expect((await call({ images: [{ data: PNG, type: 'image/png' }] })).status).toBe(403)
    expect(h.models).toEqual([])
  })
})
