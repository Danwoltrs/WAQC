import { NextResponse, type NextRequest } from 'next/server'
import { SchemaType, type ResponseSchema, type StringSchema } from '@google/generative-ai'
import sharp from 'sharp'
import { fail, handle, json, requireStaff } from '@/lib/calibration/server'
import { MAX_SLEEVE_PHOTOS, SLEEVE_PROMPT, normalizeSleeve } from '@/lib/calibration/sleeve'
import { GeminiError, generateWithFallback, geminiModelOrder, pingGemini, warmGemini } from '@/lib/gemini'

export const dynamic = 'force-dynamic'
// A reading takes a few seconds, more on a slow model
export const maxDuration = 60

const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
/** Base64 characters per photo: a phone photo the browser couldn't shrink still fits. */
const MAX_CHARS = 8_000_000

const text: StringSchema = { type: SchemaType.STRING }
const SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    name: text, quality: text, farm: text, producer: text, origin: text, region: text, altitude: text,
    process: text, crop_year: text, screen: text, exporter: text, reference: text,
    varieties: { type: SchemaType.ARRAY, items: text },
    unsure: { type: SchemaType.ARRAY, items: text },
    text,
  },
  required: ['text'],
}

/** Upright and no bigger than the model needs; a format sharp can't open goes as sent. */
async function prepare(data: string, type: string): Promise<{ data: string; mimeType: string }> {
  try {
    const out = await sharp(Buffer.from(data, 'base64'))
      .rotate()
      .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer()
    return { data: out.toString('base64'), mimeType: 'image/jpeg' }
  } catch {
    return { data, mimeType: type }
  }
}

/** What went wrong, in words the staff can act on. */
function whyNot(e: GeminiError): string {
  if (e.keyRefused) return `The Gemini key on the server was refused (${e.message}).`
  if (e.status === 429) return 'Gemini is over its quota for this key right now.'
  if (e.status === 503) return 'Gemini is overloaded right now.'
  if (e.status === 504) return 'Gemini took too long to answer.'
  return `Gemini answered: ${e.message}`
}

/**
 * POST { images: [{ data: base64, type }] }: read a sample sleeve's label and
 * answer with the lot fields it gives. Staff only; nothing is stored.
 */
export const POST = handle('read sleeve', async (request: NextRequest) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff

  const body = await request.json().catch(() => null)
  const images: unknown = body?.images
  if (!Array.isArray(images) || images.length === 0) return fail('Send at least one photo', 400)
  if (images.length > MAX_SLEEVE_PHOTOS) return fail(`At most ${MAX_SLEEVE_PHOTOS} photos at a time`, 400)
  const photos: { data: string; type: string }[] = []
  for (const img of images) {
    const data = typeof img?.data === 'string' ? img.data.replace(/^data:[^,]*,/, '') : ''
    const type = typeof img?.type === 'string' ? img.type.toLowerCase() : 'image/jpeg'
    if (!data || !TYPES.has(type)) return fail('Use a JPEG, PNG, WebP or HEIC photo', 400)
    if (data.length > MAX_CHARS) return fail('That photo is too large', 413)
    photos.push({ data, type })
  }

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return fail('Reading photos is not set up on this server (GEMINI_API_KEY)', 503)

  const parts = [SLEEVE_PROMPT, ...(await Promise.all(photos.map((p) => prepare(p.data, p.type)))).map((inlineData) => ({ inlineData }))]
  const started = Date.now()
  let answer: string
  let model: string
  try {
    ;({ text: answer, model } = await generateWithFallback(apiKey, parts, {
      model: process.env.GEMINI_SLEEVE_MODEL,
      // no temperature: Gemini 3 reads worse below its default
      generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 2048 },
      label: 'sleeve read',
      // printed labels: the lite models read them in a second or two, and full Flash joins if they're quiet
      fast: true,
      hedgeMs: 4_000,
    }))
  } catch (e) {
    const why = e instanceof GeminiError ? whyNot(e) : 'The reader stopped unexpectedly.'
    const tried = e instanceof GeminiError && e.tried ? ` (Tried ${e.tried}.)` : ''
    return fail(`Could not read the photo. ${why} Try again, or fill the lot in by hand.${tried}`, 502)
  }
  let raw: unknown
  try {
    raw = JSON.parse(answer.replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch {
    console.error(`[calibration] sleeve read (${model}) gave no JSON:`, answer.slice(0, 300))
    return fail('Could not make sense of the photo. Try a closer, sharper one.', 502)
  }
  return json({ ...normalizeSleeve(raw), model, seconds: Number(((Date.now() - started) / 1000).toFixed(1)) })
})

/**
 * GET: is the reader set up, and which models would it try? With ?test=1 each
 * of the first three is also asked a short question and timed; ?warm=1 (sent
 * when the lot dialog opens) gets the reader ready for the photo. Staff only.
 */
export const GET = handle('sleeve reader status', async (request: NextRequest) => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return json({ configured: false, models: [] })
  const query = new URL(request.url).searchParams
  if (query.has('warm')) {
    await warmGemini(apiKey, process.env.GEMINI_SLEEVE_MODEL, true)
    return json({ configured: true })
  }
  const models = await geminiModelOrder(apiKey, process.env.GEMINI_SLEEVE_MODEL, true)
  if (!query.has('test')) return json({ configured: true, models })
  return json({ configured: true, models, test: await pingGemini(apiKey, models.slice(0, 3)) })
})
