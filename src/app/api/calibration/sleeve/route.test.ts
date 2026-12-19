import { NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  staff: true,
  models: [] as string[],
  answers: {} as Record<string, string | Error>,
  /** what the key's model list holds; null: the list can't be read */
  listed: null as string[] | null,
  fallback: null as Error | null,
  /** per try: the thinking settings and time limit sent */
  sent: [] as { model: string; thinking: unknown; timeout?: number }[],
}))

vi.mock('@/lib/calibration/server', async (orig) => ({
  ...(await orig<typeof import('@/lib/calibration/server')>()),
  requireStaff: async () => (h.staff ? { userId: 'u1', name: 'Staff', laboratoryId: null } : NextResponse.json({ error: 'Forbidden' }, { status: 403 })),
}))

vi.mock('@google/generative-ai', async (orig) => ({
  ...(await orig<typeof import('@google/generative-ai')>()),
  GoogleGenerativeAI: class {
    getGenerativeModel({ model, generationConfig }: { model: string; generationConfig?: { thinkingConfig?: unknown } }) {
      return {
        generateContent: async (_parts: unknown, opts?: { timeout?: number }) => {
          h.models.push(model)
          h.sent.push({ model, thinking: generationConfig?.thinkingConfig, timeout: opts?.timeout })
          const refuse = h.answers[`${model}:thinking`]
          if (refuse instanceof Error && generationConfig?.thinkingConfig) throw refuse
          const a = h.answers[model] ?? h.fallback ?? Object.assign(new Error(`models/${model} is not found`), { status: 404 })
          if (a instanceof Error) throw a
          return { response: { text: () => a } }
        },
      }
    }
  },
}))

import { resetGeminiCache } from '@/lib/gemini'
import { GET, POST } from './route'

// 1×1 transparent PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const call = (body: unknown) =>
  POST(new Request('http://x/api/calibration/sleeve', { method: 'POST', body: JSON.stringify(body) }) as never)
const photo = { images: [{ data: PNG, type: 'image/png' }] }
const googleError = (status: number, text: string) =>
  Object.assign(new Error(`[GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/x:generateContent: [${status}] ${text}`), { status })
const LISTED = [
  'models/gemini-3.5-flash-lite', 'models/gemini-3.6-flash-preview', 'models/gemini-3.5-flash',
  'models/gemini-3.5-flash-preview-tts', 'models/text-embedding-004', 'models/gemini-3.5-pro',
]

describe('POST /api/calibration/sleeve', () => {
  beforeEach(() => {
    h.staff = true
    h.models = []
    h.answers = {}
    h.listed = LISTED
    h.fallback = null
    h.sent = []
    resetGeminiCache()
    vi.stubEnv('GEMINI_API_KEY', 'key')
    vi.stubEnv('GEMINI_SLEEVE_MODEL', '')
    vi.stubEnv('GEMINI_MODEL', '')
    vi.stubGlobal('fetch', async () => {
      if (!h.listed) throw new Error('offline')
      return new Response(JSON.stringify({ models: h.listed.map((name) => ({ name, supportedGenerationMethods: ['generateContent'] })) }))
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reads the sleeve with a lite model first: printed labels need no more', async () => {
    h.answers['gemini-3.5-flash-lite'] = JSON.stringify({ name: 'Cerrado NY2', process: 'cereja descascado', varieties: ['catuai amarelo'], unsure: ['process'], text: 'CERRADO' })
    const res = await call(photo)
    expect(res.status).toBe(200)
    expect(h.models).toEqual(['gemini-3.5-flash-lite'])
    expect(await res.json()).toEqual({
      fields: { name: 'Cerrado NY2', process: 'Pulped natural', variety: 'Yellow Catuaí' },
      unsure: ['process'],
      text: 'CERRADO',
      model: 'gemini-3.5-flash-lite',
      seconds: expect.any(Number),
    })
  })

  it('moves past a retired or failing model, and starts with the one that worked next time', async () => {
    h.answers['gemini-3.5-flash-lite'] = googleError(400, 'Bad Request This model is no longer available to new users.')
    h.answers['gemini-flash-lite-latest'] = googleError(500, 'Internal Server Error')
    h.answers['gemini-3.5-flash'] = '{"text":"ok"}'
    expect((await call(photo)).status).toBe(200)
    expect(h.models).toEqual(['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash'])
    h.models = []
    expect((await call(photo)).status).toBe(200)
    expect(h.models).toEqual(['gemini-3.5-flash'])
  })

  it("falls back to Google's aliases when the model list can't be read", async () => {
    h.listed = null
    h.answers['gemini-flash-latest'] = '{"text":"ok"}'
    expect((await call(photo)).status).toBe(200)
    expect(h.models).toEqual(['gemini-flash-lite-latest', 'gemini-flash-latest'])
  })

  it('tries GEMINI_SLEEVE_MODEL first', async () => {
    vi.stubEnv('GEMINI_SLEEVE_MODEL', 'gemini-x')
    h.answers['gemini-x'] = '```json\n{"text":"x"}\n```'
    const res = await call({ images: [{ data: `data:image/png;base64,${PNG}`, type: 'image/png' }] })
    expect(res.status).toBe(200)
    expect(h.models).toEqual(['gemini-x'])
  })

  it('stops at a refused key and says why', async () => {
    h.fallback = googleError(400, 'Bad Request API key not valid. Please pass a valid API key.')
    const res = await call(photo)
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/key on the server was refused \(\[400\] Bad Request API key not valid/)
    expect(h.models).toEqual(['gemini-3.5-flash-lite'])
  })

  it('names a used-up quota, and a model that answers nonsense', async () => {
    h.fallback = googleError(429, 'Too Many Requests You exceeded your current quota.')
    const res = await call(photo)
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/^Could not read the photo\. Gemini is over its quota for this key right now\. Try again, or fill the lot in by hand\. \(Tried gemini-3\.5-flash-lite 0\.\d s \[429\] Too Many Requests/)
    expect(h.models).toHaveLength(4)
    h.fallback = null
    h.answers['gemini-3.5-flash-lite'] = 'not json'
    expect((await call(photo)).status).toBe(502)
  })

  it('keeps the thinking minimal and every try within a time limit', async () => {
    vi.stubEnv('GEMINI_SLEEVE_MODEL', 'gemini-2.5-flash')
    h.answers['gemini-2.5-flash'] = googleError(503, 'Service Unavailable The model is overloaded.')
    h.answers['gemini-3.5-flash-lite'] = '{"text":"ok"}'
    expect((await call(photo)).status).toBe(200)
    expect(h.sent.map(({ model, thinking }) => [model, thinking])).toEqual([
      ['gemini-2.5-flash', { thinkingBudget: 0 }],
      ['gemini-3.5-flash-lite', { thinkingLevel: 'minimal' }],
    ])
    for (const { timeout } of h.sent) expect(timeout).toBeGreaterThan(40_000)
    for (const { timeout } of h.sent) expect(timeout).toBeLessThanOrEqual(45_000)
  })

  it('tries each way of keeping the thinking short, then remembers the one taken', async () => {
    h.answers['gemini-3.5-flash-lite:thinking'] = googleError(400, "Bad Request Invalid value at 'generation_config.thinking_config'.")
    h.answers['gemini-3.5-flash-lite'] = '{"text":"ok"}'
    expect((await call(photo)).status).toBe(200)
    expect(h.sent.map((x) => x.thinking)).toEqual([
      { thinkingLevel: 'minimal' }, { thinkingLevel: 'MINIMAL' }, { thinkingLevel: 'low' }, { thinkingLevel: 'LOW' },
      { thinkingBudget: 0 }, { thinkingBudget: 512 }, undefined,
    ])
    h.sent = []
    expect((await call(photo)).status).toBe(200)
    expect(h.sent.map((x) => x.thinking)).toEqual([undefined])
  })

  it('hands a slow model over to the next, and says so when all are slow', async () => {
    const slow = () => Object.assign(new Error('Request aborted when fetching https://x: This operation was aborted'), { name: 'GoogleGenerativeAIAbortError' })
    h.answers['gemini-3.5-flash-lite'] = slow()
    h.answers['gemini-flash-lite-latest'] = '{"text":"ok"}'
    expect((await call(photo)).status).toBe(200)
    h.answers = {}
    h.models = []
    resetGeminiCache()
    h.fallback = slow()
    const res = await call(photo)
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/^Could not read the photo\. Gemini took too long to answer\. Try again, or fill the lot in by hand\. \(Tried gemini-3\.5-flash-lite 0\.\d s too slow · gemini-flash-lite-latest /)
  })

  it('needs staff, photos and a key', async () => {
    expect((await call({ images: [] })).status).toBe(400)
    expect((await call({ images: [{ data: PNG, type: 'application/pdf' }] })).status).toBe(400)
    expect((await call({ images: Array(5).fill({ data: PNG, type: 'image/png' }) })).status).toBe(400)
    vi.stubEnv('GEMINI_API_KEY', '')
    expect((await call(photo)).status).toBe(503)
    h.staff = false
    expect((await call(photo)).status).toBe(403)
    expect(h.models).toEqual([])
  })
})

describe('GET /api/calibration/sleeve', () => {
  beforeEach(() => {
    h.staff = true
    resetGeminiCache()
    vi.stubEnv('GEMINI_SLEEVE_MODEL', '')
    vi.stubEnv('GEMINI_MODEL', '')
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ models: LISTED.map((name) => ({ name, supportedGenerationMethods: ['generateContent'] })) })))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('shows whether the reader is set up and the models it would try', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'key')
    expect(await (await GET(new Request('http://x/api/calibration/sleeve') as never)).json()).toEqual({
      configured: true,
      models: ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash', 'gemini-3.6-flash-preview', 'gemini-flash-latest'],
    })
    vi.stubEnv('GEMINI_API_KEY', '')
    expect(await (await GET(new Request('http://x/api/calibration/sleeve') as never)).json()).toEqual({ configured: false, models: [] })
  })

  it('warms up the first two models when the lot dialog opens', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'key')
    h.models = []
    h.answers = { 'gemini-3.5-flash-lite': 'OK' }
    expect(await (await GET(new Request('http://x/api/calibration/sleeve?warm=1') as never)).json()).toEqual({ configured: true })
    expect(h.models.sort()).toEqual(['gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])
  })
})
