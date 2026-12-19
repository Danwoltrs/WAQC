import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Behaviour = string | Error | 'hang'
const h = vi.hoisted(() => ({
  behaviour: {} as Record<string, Behaviour>,
  calls: [] as string[],
  aborted: [] as string[],
}))

vi.mock('@google/generative-ai', async (orig) => ({
  ...(await orig<typeof import('@google/generative-ai')>()),
  GoogleGenerativeAI: class {
    getGenerativeModel({ model }: { model: string }) {
      return {
        generateContent: (_parts: unknown, opts: { signal: AbortSignal; timeout: number }) => {
          h.calls.push(model)
          const b = h.behaviour[model] ?? Object.assign(new Error(`models/${model} is not found`), { status: 404 })
          if (b === 'hang') {
            // like the SDK: the request ends at its timeout, or when stopped
            return new Promise((_, reject) => {
              const abort = (why: string) => reject(Object.assign(new Error(`This operation was ${why}`), { name: 'GoogleGenerativeAIAbortError' }))
              const t = setTimeout(() => abort('aborted (timeout)'), opts.timeout)
              opts.signal.addEventListener('abort', () => {
                clearTimeout(t)
                h.aborted.push(model)
                abort('aborted')
              })
            })
          }
          if (b instanceof Error) return Promise.reject(b)
          return Promise.resolve({ response: { text: () => b } })
        },
      }
    }
  },
}))

import { GeminiError, generateWithFallback, pingGemini, rankFlashModels, resetGeminiCache, thinkingStyles } from './gemini'

const LISTED = ['models/gemini-3.5-flash', 'models/gemini-3.5-flash-lite']

describe('rankFlashModels', () => {
  it('puts the newest stable Flash first, then previews, then lite; drops the rest', () => {
    expect(rankFlashModels([
      'models/gemini-2.5-flash-lite', 'models/gemini-3-flash-preview', 'models/gemini-2.5-flash',
      'models/gemini-3.5-flash', 'models/gemini-3.5-flash-preview-tts', 'models/gemini-3.5-pro',
      'models/gemini-2.5-flash-image', 'models/text-embedding-004', 'models/gemini-3.5-flash-lite',
    ])).toEqual(['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'])
  })
})

describe('thinkingStyles', () => {
  it('keeps the thinking short in the way each family takes it', () => {
    expect(thinkingStyles('gemini-2.0-flash')).toEqual([null])
    expect(thinkingStyles('gemini-2.5-flash-lite')).toEqual([null])
    expect(thinkingStyles('gemini-2.5-flash')).toEqual([{ thinkingBudget: 0 }, null])
    expect(thinkingStyles('gemini-flash-latest')[0]).toEqual({ thinkingLevel: 'minimal' })
    expect(thinkingStyles('gemini-3.5-flash').at(-1)).toBeNull()
  })
})

describe('generateWithFallback', () => {
  beforeEach(() => {
    h.behaviour = {}
    h.calls = []
    h.aborted = []
    resetGeminiCache()
    vi.stubEnv('GEMINI_MODEL', '')
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ models: LISTED.map((name) => ({ name, supportedGenerationMethods: ['generateContent'] })) })))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('starts a fast lite model alongside a quiet one; the first answer wins and the other is stopped', async () => {
    h.behaviour['gemini-flash-latest'] = 'hang'
    h.behaviour['gemini-3.5-flash-lite'] = 'from lite'
    const pending = generateWithFallback('key', ['read this'])
    await vi.advanceTimersByTimeAsync(8_000)
    expect(h.calls).toEqual(['gemini-flash-latest'])
    await vi.advanceTimersByTimeAsync(1_500)
    await expect(pending).resolves.toEqual({ text: 'from lite', model: 'gemini-3.5-flash-lite' })
    expect(h.calls).toEqual(['gemini-flash-latest', 'gemini-3.5-flash-lite'])
    expect(h.aborted).toEqual(['gemini-flash-latest'])
  })

  it('a quick read starts with lite, and full Flash joins when lite is quiet', async () => {
    h.behaviour['gemini-3.5-flash-lite'] = 'hang'
    h.behaviour['gemini-3.5-flash'] = 'from flash'
    const pending = generateWithFallback('key', ['read this'], { fast: true, hedgeMs: 4_000 })
    await vi.advanceTimersByTimeAsync(3_900)
    expect(h.calls).toEqual(['gemini-3.5-flash-lite'])
    await vi.advanceTimersByTimeAsync(200)
    await expect(pending).resolves.toEqual({ text: 'from flash', model: 'gemini-3.5-flash' })
    expect(h.aborted).toEqual(['gemini-3.5-flash-lite'])
  })

  it('names every model it tried when none answers in time', async () => {
    for (const m of ['gemini-flash-latest', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest']) h.behaviour[m] = 'hang'
    const settled = generateWithFallback('key', ['read this'], { deadlineMs: 20_000 }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(20_000)
    const e = await settled
    expect(e).toBeInstanceOf(GeminiError)
    expect(e.message).toBe('took too long to answer')
    expect(e.status).toBe(504)
    // the second one started at 9 s; at 18 s there was no time left for a third
    expect(h.calls).toEqual(['gemini-flash-latest', 'gemini-3.5-flash-lite'])
    expect(e.tried).toBe('gemini-flash-latest 20.0 s too slow · gemini-3.5-flash-lite 11.0 s too slow')
  })

  it('stops at once when the key is refused', async () => {
    h.behaviour['gemini-flash-latest'] = Object.assign(new Error('[400 Bad Request] API key not valid. Please pass a valid API key.'), { status: 400 })
    const e = await generateWithFallback('key', ['x']).catch((x) => x)
    expect(e).toBeInstanceOf(GeminiError)
    expect(e.keyRefused).toBe(true)
    expect(h.calls).toEqual(['gemini-flash-latest'])
  })
})

describe('pingGemini', () => {
  it('times a short question to each model', async () => {
    h.behaviour = { 'gemini-a': 'OK', 'gemini-b': Object.assign(new Error('[429 Too Many Requests] Quota exceeded.'), { status: 429 }) }
    const out = await pingGemini('key', ['gemini-a', 'gemini-b'])
    expect(out).toEqual([
      { model: 'gemini-a', seconds: expect.any(Number), answer: 'OK' },
      { model: 'gemini-b', seconds: expect.any(Number), error: '[429 Too Many Requests] Quota exceeded.' },
    ])
  })
})
