import { GoogleGenerativeAI, type GenerationConfig, type Part } from '@google/generative-ai'

/**
 * Which Gemini model to read a photo with. Google retires models every few
 * months (2.0 Flash in June 2026, 2.5 Flash in December 2026), so nothing here
 * names a version: the key is asked which models it can reach and the newest
 * Flash goes first. GEMINI_MODEL (or a route's own variable) can pin one.
 */

/** Google's own "newest Flash" aliases, tried when the list can't be read. */
const ALIASES = ['gemini-flash-latest', 'gemini-flash-lite-latest']
/** Flash models that are not for reading a photo into text. */
const NOT_FOR_TEXT = /tts|image|audio|live|embedding|thinking|exp|robotics|computer|native|learnlm|gemma|veo|imagen/i
const LIST_TTL_MS = 10 * 60_000
const MAX_TRIES = 5

type Listed = { name?: string; supportedGenerationMethods?: string[] }

/** Newest stable Flash first, then previews, then the lite models. */
export function rankFlashModels(names: string[]): string[] {
  const seen = new Set<string>()
  const ranked: { name: string; lite: boolean; preview: boolean; version: number }[] = []
  for (const full of names) {
    const name = full.replace(/^models\//, '')
    const m = /^gemini-(\d+(?:\.\d+)?)-flash(-lite)?(?:-(.+))?$/.exec(name)
    if (!m || NOT_FOR_TEXT.test(name) || seen.has(name)) continue
    seen.add(name)
    ranked.push({ name, lite: !!m[2], preview: /preview/.test(m[3] ?? ''), version: Number(m[1]) })
  }
  ranked.sort((a, b) =>
    Number(a.lite) - Number(b.lite) ||
    Number(a.preview) - Number(b.preview) ||
    b.version - a.version ||
    a.name.length - b.name.length ||
    a.name.localeCompare(b.name))
  return ranked.map((r) => r.name)
}

let listed: { at: number; names: string[] } | null = null
/** The model that answered last: it goes first next time. */
let lastGood: string | null = null

async function listFlashModels(apiKey: string): Promise<string[]> {
  if (listed && Date.now() - listed.at < LIST_TTL_MS) return listed.names
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = (await res.json()) as { models?: Listed[] }
    const names = rankFlashModels(
      (body.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name ?? ''),
    )
    listed = { at: Date.now(), names }
    return names
  } catch (e) {
    console.warn('[gemini] could not list the models:', e instanceof Error ? e.message : e)
    return []
  }
}

/** The order to try models in: a pinned one, the last that worked, Google's alias, then the newest listed. */
export async function geminiModelOrder(apiKey: string, pinned?: string | null): Promise<string[]> {
  const names = await listFlashModels(apiKey)
  const order = [pinned?.trim(), process.env.GEMINI_MODEL?.trim(), lastGood, ALIASES[0], ...names, ALIASES[1]]
  return [...new Set(order.filter((m): m is string => !!m))]
}

export class GeminiError extends Error {
  constructor(
    message: string,
    /** HTTP status Google answered with, when there was one */
    readonly status: number | undefined,
    /** the key itself was refused: no other model will do better */
    readonly keyRefused: boolean,
  ) {
    super(message)
    this.name = 'GeminiError'
  }
}

/** Google's answer in one short line, without the SDK's wrapping. */
export function geminiReason(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  const line = msg
    .replace(/^\[GoogleGenerativeAI Error\]:\s*/, '')
    .replace(/^Error fetching from \S+:\s*/, '')
    .split(/(?<=\.)\s/)[0]
  return line.length > 180 ? `${line.slice(0, 177)}…` : line
}

const statusOf = (e: unknown) => (e as { status?: number })?.status
const missing = (e: unknown) =>
  statusOf(e) === 404 || /not found|not supported for generateContent|no longer available|has been (shut ?down|retired|deprecated)|is not available/i.test(geminiReason(e))
const keyRefused = (e: unknown) =>
  statusOf(e) === 401 || /API key not valid|API_KEY_INVALID|API key expired|API key was reported as leaked|has not been used in project|is disabled/i.test(geminiReason(e))

/**
 * Ask the first model that answers. A retired, missing or overloaded model
 * hands over to the next; a refused key stops at once.
 */
export async function generateWithFallback(
  apiKey: string,
  parts: (string | Part)[],
  opts: { generationConfig?: GenerationConfig; model?: string | null; label?: string } = {},
): Promise<{ text: string; model: string }> {
  const ai = new GoogleGenerativeAI(apiKey)
  const models = (await geminiModelOrder(apiKey, opts.model)).slice(0, MAX_TRIES)
  let worst: unknown = null
  for (const name of models) {
    try {
      const model = ai.getGenerativeModel({ model: name, generationConfig: opts.generationConfig })
      const text = (await model.generateContent(parts)).response.text()
      lastGood = name
      return { text, model: name }
    } catch (e) {
      console.error(`[gemini] ${opts.label ?? 'request'} with ${name} failed:`, geminiReason(e))
      if (lastGood === name) lastGood = null
      if (keyRefused(e)) throw new GeminiError(geminiReason(e), statusOf(e), true)
      // a model that answered with a real error says more than one that isn't there
      if (!worst || (missing(worst) && !missing(e))) worst = e
    }
  }
  if (!worst) throw new GeminiError('No Gemini model to try', undefined, false)
  throw new GeminiError(geminiReason(worst), statusOf(worst), false)
}

/** For tests: forget the listed models and the last one that worked. */
export function resetGeminiCache() {
  listed = null
  lastGood = null
}
