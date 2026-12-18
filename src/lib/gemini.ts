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
const MAX_TRIES = 4
/** All tries together stay under the route's 60 s, with room to answer. */
const DEADLINE_MS = 45_000
/** A model still quiet after this gets a second one (a fast lite) alongside. */
const HEDGE_MS = 9_000
/** Below this, another try can't finish. */
const MIN_TRY_MS = 6_000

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
      signal: AbortSignal.timeout(5000),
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
    /** each model tried, how long it took and how it ended */
    readonly tried: string = '',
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

const timedOut = (e: unknown) =>
  (e as { name?: string })?.name === 'GoogleGenerativeAIAbortError' || /aborted|timed? ?out|deadline/i.test(e instanceof Error ? e.message : String(e))
const statusOf = (e: unknown) => (timedOut(e) ? 504 : (e as { status?: number })?.status)
const thinkingRefused = (e: unknown) => statusOf(e) === 400 && /thinking|thought/i.test(geminiReason(e))
const missing = (e: unknown) =>
  statusOf(e) === 404 || /not found|not supported for generateContent|no longer available|has been (shut ?down|retired|deprecated)|is not available/i.test(geminiReason(e))
const keyRefused = (e: unknown) =>
  statusOf(e) === 401 || /API key not valid|API_KEY_INVALID|API key expired|API key was reported as leaked|has not been used in project|is disabled/i.test(geminiReason(e))
const isLite = (model: string) => /lite/.test(model)
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`

/**
 * Reading a label needs little thought, and the newer models think at length
 * unless told otherwise. Each model gets the first of these it accepts; the
 * plain request (null) comes last.
 */
export function thinkingStyles(model: string): (Record<string, unknown> | null)[] {
  if (/^gemini-(1|2\.0)/.test(model) || /^gemini-2\.5-flash-lite/.test(model)) return [null]
  if (/^gemini-2\.5-flash/.test(model)) return [{ thinkingBudget: 0 }, null]
  return [{ thinkingLevel: 'low' }, { thinkingLevel: 'LOW' }, { thinkingBudget: 512 }, null]
}

async function ask(
  ai: GoogleGenerativeAI,
  model: string,
  parts: (string | Part)[],
  config: GenerationConfig | undefined,
  request: { signal: AbortSignal; timeout: number },
): Promise<string> {
  const styles = thinkingStyles(model)
  for (let k = 0; ; k++) {
    const thinking = styles[k]
    const generationConfig = thinking ? ({ ...config, thinkingConfig: thinking } as GenerationConfig) : config
    try {
      const result = await ai.getGenerativeModel({ model, generationConfig }).generateContent(parts, request)
      return result.response.text()
    } catch (e) {
      // this way of keeping the thinking short isn't taken: the next one
      if (k < styles.length - 1 && thinkingRefused(e) && !request.signal.aborted) continue
      throw e
    }
  }
}

/**
 * Ask Gemini, within a deadline. A model that fails hands over to the next;
 * one that stays quiet gets a second one alongside, and the first answer wins.
 * A refused key stops at once.
 */
export async function generateWithFallback(
  apiKey: string,
  parts: (string | Part)[],
  opts: { generationConfig?: GenerationConfig; model?: string | null; label?: string; deadlineMs?: number } = {},
): Promise<{ text: string; model: string }> {
  const started = Date.now()
  const deadline = started + (opts.deadlineMs ?? DEADLINE_MS)
  const label = opts.label ?? 'request'
  const ai = new GoogleGenerativeAI(apiKey)
  const queue = (await geminiModelOrder(apiKey, opts.model)).slice(0, MAX_TRIES)
  const tried: string[] = []
  const running = new Map<string, AbortController>()
  let worst: unknown = null
  let settled = false

  return new Promise((resolve, reject) => {
    const stop = () => {
      settled = true
      for (const c of running.values()) c.abort()
      running.clear()
    }
    const giveUp = () => {
      if (settled || running.size > 0) return
      stop()
      const summary = tried.join(' · ')
      if (!worst) return reject(new GeminiError('No Gemini model to try', undefined, false, summary))
      reject(new GeminiError(timedOut(worst) ? 'took too long to answer' : geminiReason(worst), statusOf(worst), false, summary))
    }
    const launch = (hedge: boolean) => {
      if (settled) return
      const left = deadline - Date.now()
      // a second opinion goes to a fast lite model when there is one
      const at = hedge ? Math.max(0, queue.findIndex(isLite)) : 0
      const name = left >= MIN_TRY_MS ? queue.splice(at, 1)[0] : undefined
      if (!name) return giveUp()
      const ctl = new AbortController()
      running.set(name, ctl)
      const t0 = Date.now()
      const quiet = setTimeout(() => launch(true), HEDGE_MS)
      ask(ai, name, parts, opts.generationConfig, { signal: ctl.signal, timeout: left }).then(
        (text) => {
          clearTimeout(quiet)
          if (settled) return
          tried.push(`${name} ${secs(Date.now() - t0)}`)
          running.delete(name)
          stop()
          lastGood = name
          console.info(`[gemini] ${label} read by ${name} in ${secs(Date.now() - started)} (${tried.join(' · ')})`)
          resolve({ text, model: name })
        },
        (e) => {
          clearTimeout(quiet)
          if (settled) return
          running.delete(name)
          const why = timedOut(e) ? 'too slow' : geminiReason(e)
          tried.push(`${name} ${secs(Date.now() - t0)} ${why}`)
          console.error(`[gemini] ${label} with ${name} failed after ${secs(Date.now() - t0)}:`, geminiReason(e))
          if (lastGood === name) lastGood = null
          if (keyRefused(e)) {
            stop()
            return reject(new GeminiError(geminiReason(e), statusOf(e), true, tried.join(' · ')))
          }
          // a model that answered with a real error says more than one that isn't there or was slow
          if (!worst || ((missing(worst) || timedOut(worst)) && !missing(e) && !timedOut(e))) worst = e
          if (queue.length > 0 && deadline - Date.now() >= MIN_TRY_MS) launch(false)
          else giveUp()
        },
      )
    }
    launch(false)
  })
}

/**
 * A short question to each model at once, timed: is the key answering, and
 * how fast? For the staff status page.
 */
export async function pingGemini(apiKey: string, models: string[], timeoutMs = 20_000) {
  const ai = new GoogleGenerativeAI(apiKey)
  return Promise.all(models.map(async (model) => {
    const t0 = Date.now()
    try {
      const text = await ask(ai, model, ['Reply with the single word OK.'], undefined, { signal: new AbortController().signal, timeout: timeoutMs })
      return { model, seconds: Number(((Date.now() - t0) / 1000).toFixed(1)), answer: text.trim().slice(0, 40) }
    } catch (e) {
      return { model, seconds: Number(((Date.now() - t0) / 1000).toFixed(1)), error: timedOut(e) ? 'too slow' : geminiReason(e) }
    }
  }))
}

/** For tests: forget the listed models and the last one that worked. */
export function resetGeminiCache() {
  listed = null
  lastGood = null
}
