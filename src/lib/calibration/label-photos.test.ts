import { describe, expect, it } from 'vitest'
import { checkNewPhotos, labelPhotoPath, saveLabelPhotos } from './label-photos'

const jpeg = { data: 'AA', type: 'image/jpeg' }

describe('labelPhotoPath', () => {
  it('is session/lot/photo.jpg', () => expect(labelPhotoPath('s', 'l', 'p')).toBe('s/l/p.jpg'))
})

describe('checkNewPhotos', () => {
  it('wants at least one photo', () => expect(checkNewPhotos([], 0)).toEqual({ ok: false, error: 'Send at least one photo' }))
  it('keeps at most 4 per lot', () => expect(checkNewPhotos([jpeg, jpeg], 3)).toEqual({ ok: false, error: 'At most 4 photos per lot' }))
  it('refuses a huge photo', () =>
    expect(checkNewPhotos([{ data: 'x'.repeat(8_000_001), type: 'image/jpeg' }], 0)).toEqual({ ok: false, error: 'That photo is too large' }))
  it('refuses other types', () =>
    expect(checkNewPhotos([{ data: 'AA', type: 'image/gif' }], 0)).toEqual({ ok: false, error: 'Use a JPEG, PNG, WebP or HEIC photo' }))
  it('strips a data: prefix', () =>
    expect(checkNewPhotos([{ data: 'data:image/jpeg;base64,AAAA', type: 'image/jpeg' }], 0)).toEqual({ ok: true, photos: [{ data: 'AAAA', type: 'image/jpeg' }] }))
})

// 1x1 transparent PNG, a real image for sharp
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const good = { data: PNG, type: 'image/png' }
const bad = { data: Buffer.from('not an image at all').toString('base64'), type: 'image/jpeg' }

function fake(opts: { uploadFailsAt?: number; insertError?: string } = {}) {
  const uploads: string[] = []
  const removed: string[][] = []
  const inserts: unknown[] = []
  const d: any = {
    storage: {
      from: () => ({
        upload: async (path: string) => {
          if (opts.uploadFailsAt === uploads.length) return { error: { message: 'upload failed' } }
          uploads.push(path)
          return { error: null }
        },
        remove: async (paths: string[]) => { removed.push(paths); return { error: null } },
      }),
    },
    from: () => {
      const q: any = {
        select: () => q, eq: () => q, order: () => q,
        limit: async () => ({ data: [], error: null }),
        insert: async (rows: unknown) => { inserts.push(rows); return { error: opts.insertError ? { message: opts.insertError } : null } },
      }
      return q
    },
  }
  return { d, uploads, removed, inserts }
}

describe('saveLabelPhotos keeps nothing half-written', () => {
  it('a photo sharp cannot read removes the earlier upload and inserts nothing', async () => {
    const f = fake()
    await expect(saveLabelPhotos(f.d, 'S', 'L', [good, bad], 'u1')).rejects.toThrow('Could not read that photo; use a JPEG')
    expect(f.uploads).toHaveLength(1)
    expect(f.removed).toEqual([[f.uploads[0]]])
    expect(f.inserts).toHaveLength(0)
  })
  it('a failed upload removes what was uploaded and inserts nothing', async () => {
    const f = fake({ uploadFailsAt: 1 })
    await expect(saveLabelPhotos(f.d, 'S', 'L', [good, good], 'u1')).rejects.toThrow('upload failed')
    expect(f.removed).toEqual([[f.uploads[0]]])
    expect(f.inserts).toHaveLength(0)
  })
  it('a failed insert removes every uploaded file', async () => {
    const f = fake({ insertError: 'insert failed' })
    await expect(saveLabelPhotos(f.d, 'S', 'L', [good, good], 'u1')).rejects.toThrow('insert failed')
    expect(f.uploads).toHaveLength(2)
    expect(f.removed).toEqual([f.uploads])
    expect(f.inserts).toHaveLength(1)
  })
})
