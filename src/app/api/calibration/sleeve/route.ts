import { NextResponse, type NextRequest } from 'next/server'
import { GoogleGenerativeAI, SchemaType, type ResponseSchema, type StringSchema } from '@google/generative-ai'
import sharp from 'sharp'
import { fail, handle, json, requireStaff } from '@/lib/calibration/server'
import { MAX_SLEEVE_PHOTOS, SLEEVE_PROMPT, normalizeSleeve } from '@/lib/calibration/sleeve'

export const dynamic = 'force-dynamic'
// A reading takes a few seconds, more on a slow model
export const maxDuration = 60

/** The first that this key can reach is used; GEMINI_SLEEVE_MODEL goes first when set. */
const MODELS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash']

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
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer()
    return { data: out.toString('base64'), mimeType: 'image/jpeg' }
  } catch {
    return { data, mimeType: type }
  }
}

const modelMissing = (e: unknown) => {
  const err = e as { status?: number; message?: string }
  return err?.status === 404 || /not found|not supported for generateContent/i.test(err?.message ?? '')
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
  const ai = new GoogleGenerativeAI(apiKey)
  const models = [...new Set([process.env.GEMINI_SLEEVE_MODEL?.trim(), ...MODELS].filter((m): m is string => !!m))]
  for (const name of models) {
    let answer: string
    try {
      const model = ai.getGenerativeModel({
        model: name,
        generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0 },
      })
      answer = (await model.generateContent(parts)).response.text()
    } catch (e) {
      if (modelMissing(e)) continue
      console.error(`[calibration] sleeve read (${name}) failed:`, e)
      return fail('Could not read the photo just now. Try again, or fill the lot in by hand.', 502)
    }
    let raw: unknown
    try {
      raw = JSON.parse(answer.replace(/^```(?:json)?\s*|\s*```$/g, ''))
    } catch {
      console.error(`[calibration] sleeve read (${name}) gave no JSON:`, answer.slice(0, 300))
      return fail('Could not make sense of the photo. Try a closer, sharper one.', 502)
    }
    return json({ ...normalizeSleeve(raw), model: name })
  }
  return fail('No reading model is available for this key', 503)
})
