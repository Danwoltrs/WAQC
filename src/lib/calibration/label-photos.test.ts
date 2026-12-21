import { describe, expect, it } from 'vitest'
import { checkNewPhotos, labelPhotoPath } from './label-photos'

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
