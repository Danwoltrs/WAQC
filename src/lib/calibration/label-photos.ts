import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { Db } from './server'
import { MAX_SLEEVE_PHOTOS } from './sleeve'
import type { LabelPhotoView, NewLabelPhoto } from './types'

/**
 * A lot's label photos: kept upright and shrunk in a private bucket, one row
 * each in calibration_sample_photos. Server only, always through the
 * service-role client (the bucket has no storage policies).
 */

export const LABEL_PHOTO_BUCKET = 'calibration-label-photos'
/** Base64 characters per photo: a phone photo the browser couldn't shrink still fits. */
export const MAX_PHOTO_CHARS = 8_000_000

const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])

export interface LabelPhotoRow {
  id: string
  session_id: string
  sample_id: string
  path: string
  position: number
}

export function labelPhotoPath(sessionId: string, sampleId: string, photoId: string): string {
  return `${sessionId}/${sampleId}/${photoId}.jpg`
}

/** Check what came in; `existing` is how many photos the lot already holds. */
export function checkNewPhotos(images: unknown, existing: number): { ok: true; photos: NewLabelPhoto[] } | { ok: false; error: string } {
  if (!Array.isArray(images) || images.length === 0) return { ok: false, error: 'Send at least one photo' }
  if (existing + images.length > MAX_SLEEVE_PHOTOS) return { ok: false, error: `At most ${MAX_SLEEVE_PHOTOS} photos per lot` }
  const photos: NewLabelPhoto[] = []
  for (const img of images) {
    const data = typeof img?.data === 'string' ? img.data.replace(/^data:[^,]*,/, '') : ''
    const type = typeof img?.type === 'string' ? img.type.toLowerCase() : 'image/jpeg'
    if (!data || !TYPES.has(type)) return { ok: false, error: 'Use a JPEG, PNG, WebP or HEIC photo' }
    if (data.length > MAX_PHOTO_CHARS) return { ok: false, error: 'That photo is too large' }
    photos.push({ data, type })
  }
  return { ok: true, photos }
}

const COLUMNS = 'id, session_id, sample_id, path, position'

/** A session's photo rows (or one lot's), ordered by lot then position. */
export async function loadLabelPhotoRows(d: Db, sessionId: string, sampleId?: string): Promise<LabelPhotoRow[]> {
  let q = d.from('calibration_sample_photos').select(COLUMNS).eq('session_id', sessionId)
  if (sampleId) q = q.eq('sample_id', sampleId)
  const { data, error } = await q.order('sample_id').order('position')
  if (error) throw new Error(error.message)
  return (data ?? []) as LabelPhotoRow[]
}

/** Signed links for the rows, grouped by lot. */
export async function signedLabelPhotos(d: Db, rows: LabelPhotoRow[], seconds = 3600): Promise<Record<string, LabelPhotoView[]>> {
  const out: Record<string, LabelPhotoView[]> = {}
  if (rows.length === 0) return out
  const { data, error } = await d.storage.from(LABEL_PHOTO_BUCKET).createSignedUrls(rows.map((r) => r.path), seconds)
  if (error) throw new Error(error.message)
  const urls = new Map<string, string>()
  for (const s of data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl)
  for (const r of rows) {
    const url = urls.get(r.path)
    if (url) (out[r.sample_id] ??= []).push({ id: r.id, url })
  }
  return out
}

/** Remove the files, then the rows. */
export async function removeLabelPhotos(d: Db, rows: Pick<LabelPhotoRow, 'id' | 'path'>[]): Promise<void> {
  if (rows.length === 0) return
  const { error } = await d.storage.from(LABEL_PHOTO_BUCKET).remove(rows.map((r) => r.path))
  if (error) throw new Error(error.message)
  const { error: e2 } = await d.from('calibration_sample_photos').delete().in('id', rows.map((r) => r.id))
  if (e2) throw new Error(e2.message)
}

/**
 * Keep the photos with a lot: each upright, at most 1280 px, as JPEG, uploaded
 * before its row is written. If anything fails, what was uploaded is removed
 * and the error thrown, so nothing is half-written.
 */
export async function saveLabelPhotos(d: Db, sessionId: string, sampleId: string, photos: NewLabelPhoto[], userId: string): Promise<LabelPhotoRow[]> {
  const bucket = d.storage.from(LABEL_PHOTO_BUCKET)
  const uploaded: string[] = []
  const cleanUp = async () => {
    if (uploaded.length) await bucket.remove(uploaded).catch(() => undefined)
  }
  try {
    const { data: last, error: lastError } = await d
      .from('calibration_sample_photos').select('position').eq('sample_id', sampleId).order('position', { ascending: false }).limit(1)
    if (lastError) throw new Error(lastError.message)
    const start = (last?.[0]?.position as number | undefined) ?? 0

    const rows: (LabelPhotoRow & { created_by: string })[] = []
    for (const [i, p] of photos.entries()) {
      let body: Buffer
      try {
        body = await sharp(Buffer.from(p.data, 'base64'))
          .rotate()
          .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer()
      } catch {
        throw new Error('Could not read that photo; use a JPEG')
      }
      const id = randomUUID()
      const path = labelPhotoPath(sessionId, sampleId, id)
      const { error } = await bucket.upload(path, body, { contentType: 'image/jpeg', upsert: false })
      if (error) throw new Error(error.message)
      uploaded.push(path)
      rows.push({ id, session_id: sessionId, sample_id: sampleId, path, position: start + i + 1, created_by: userId })
    }
    const { error } = await d.from('calibration_sample_photos').insert(rows)
    if (error) throw new Error(error.message)
    return rows.map(({ created_by: _by, ...row }) => row)
  } catch (e) {
    await cleanUp()
    throw e
  }
}

/** Every kept photo as a JPEG data URI, per lot, for the report PDF. Never throws: a failure is logged and what was fetched stays. */
export async function labelPhotoDataUris(d: Db, sessionId: string): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {}
  try {
    const rows = await loadLabelPhotoRows(d, sessionId)
    const files = await Promise.all(
      rows.map(async (r) => {
        try {
          const { data, error } = await d.storage.from(LABEL_PHOTO_BUCKET).download(r.path)
          if (error || !data) throw new Error(error?.message ?? 'empty')
          return Buffer.from(await data.arrayBuffer()).toString('base64')
        } catch (e) {
          console.error('[calibration] label photo for the report not fetched:', r.path, e)
          return null
        }
      }),
    )
    rows.forEach((r, i) => {
      const b64 = files[i]
      if (b64) (out[r.sample_id] ??= []).push(`data:image/jpeg;base64,${b64}`)
    })
  } catch (e) {
    console.error('[calibration] label photos for the report not loaded:', e)
  }
  return out
}
