'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, ImageIcon, ImagePlus, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MAX_SLEEVE_PHOTOS, type SleeveRead } from '@/lib/calibration/sleeve'
import type { NewLabelPhoto } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { staffApi } from './api'

type Photo = { id: number; data: string; type: string; thumb: string | null }

/** Longest side sent: plenty for a label, small enough to upload on a phone. */
const MAX_EDGE = 1280

const asDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })

/** An iPhone photo. Desktop browsers other than Safari can't open one, and Windows often gives it no type. */
const isHeic = (file: File) => /^image\/hei[cf]$/i.test(file.type) || /\.(heic|heif)$/i.test(file.name)

/** The HEIC as a JPEG, converted in the browser; the converter loads only when a HEIC is picked. */
async function heicToJpeg(file: File): Promise<File> {
  try {
    const { heicTo } = await import('heic-to')
    const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 })
    return new File([jpeg], file.name.replace(/\.(heic|heif)$/i, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    throw new Error('Could not open that HEIC photo. Try a JPEG.')
  }
}

/**
 * Upright JPEG, at most MAX_EDGE across. A HEIC the browser can't open is
 * converted to a JPEG first; any other photo it can't open goes as it is.
 */
async function shrink(file: File, id: number): Promise<Photo> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const url = canvas.toDataURL('image/jpeg', 0.82)
    return { id, data: url.slice(url.indexOf(',') + 1), type: 'image/jpeg', thumb: url }
  } catch {
    if (isHeic(file)) return shrink(await heicToJpeg(file), id)
    if (file.size > 5_500_000) throw new Error('That photo is too large to send. Try a JPEG.')
    const url = await asDataUrl(file)
    return { id, data: url.slice(url.indexOf(',') + 1), type: file.type || 'image/jpeg', thumb: null }
  }
}

/**
 * Photos of a lot's sample sleeve. Each new photo reads the label again with
 * every photo taken so far (front and back read better together) and hands
 * the reading to the form.
 */
/** A slow read says it is still going. */
function ReadingLabel() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <span className="inline-flex items-center gap-1.5">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      {seconds < 8 ? 'Reading the label…' : `Still reading the label… ${seconds} s`}
    </span>
  )
}

export function SleevePhotos({ onRead, onPhotos, max = MAX_SLEEVE_PHOTOS }: { onRead: (read: SleeveRead) => number; onPhotos?: (photos: NewLabelPhoto[]) => void; /** Room for new photos: the lot's cap less the ones already kept. */ max?: number }) {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ filled: number; unsure: number; text: string | null; seconds: number | null } | null>(null)
  const [touch, setTouch] = useState(false)
  const [over, setOver] = useState(false)
  const camera = useRef<HTMLInputElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const nextId = useRef(1)
  const latest = useRef(0)

  // On a phone the camera opens straight away; elsewhere it is just a file picker
  useEffect(() => setTouch(window.matchMedia('(pointer: coarse)').matches), [])
  // the reader gets ready while the camera opens, so the first photo is read as fast as the next
  useEffect(() => {
    staffApi('/api/calibration/sleeve?warm=1').catch(() => {})
  }, [])

  const report = (list: Photo[]) => onPhotos?.(list.map(({ data, type }) => ({ data, type })))

  const read = async (list: Photo[]) => {
    const ticket = ++latest.current
    setReading(true)
    setError(null)
    try {
      const r = await staffApi<SleeveRead & { seconds?: number }>('/api/calibration/sleeve', {
        method: 'POST',
        body: JSON.stringify({ images: list.map(({ data, type }) => ({ data, type })) }),
      })
      if (ticket !== latest.current) return
      const filled = onRead(r)
      setResult({ filled, unsure: r.unsure.length, text: r.text, seconds: typeof r.seconds === 'number' ? r.seconds : null })
    } catch (e) {
      if (ticket !== latest.current) return
      const msg = e instanceof Error ? e.message : 'Could not read the photo'
      // the host cut the request off before the server could answer
      setError(/\(50[34]\)/.test(msg) ? 'The reader took too long. Try again, or fill the lot in by hand.' : msg)
    } finally {
      if (ticket === latest.current) setReading(false)
    }
  }

  const add = async (picked: FileList | File[] | null) => {
    const images = Array.from(picked ?? []).filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name))
    if (images.length === 0) return
    const room = max - photos.length
    if (room <= 0) {
      setError(`Up to ${MAX_SLEEVE_PHOTOS} photos per lot. Remove one first.`)
      return
    }
    setError(null)
    try {
      const fresh = await Promise.all(images.slice(0, room).map((f) => shrink(f, nextId.current++)))
      const list = [...photos, ...fresh]
      setPhotos(list)
      report(list)
      if (images.length > room) setError(`Kept the first ${room}: up to ${MAX_SLEEVE_PHOTOS} photos per lot.`)
      await read(list)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open that photo')
    }
  }

  const remove = (id: number) => {
    const list = photos.filter((x) => x.id !== id)
    setPhotos(list)
    report(list)
    // a reading still on its way was for the old set
    latest.current++
    setReading(false)
  }

  const more = photos.length > 0
  const full = photos.length >= max

  const status = error ? (
    <span className="text-destructive">{error}</span>
  ) : reading ? (
    <ReadingLabel />
  ) : result ? (
    result.filled === 0 ? (
      'Nothing new on the label. A closer, sharper photo may help.'
    ) : (
      <>
        Filled {result.filled} {result.filled === 1 ? 'field' : 'fields'}<span className="max-sm:hidden"> from the label</span>
        {result.unsure > 0 && <> · <span className="font-medium text-amber-700 dark:text-amber-400">{result.unsure} hard to read, check {result.unsure === 1 ? 'it' : 'them'}</span></>}
        <span className="max-sm:hidden">. Fields you typed are never replaced</span>.
        {result.seconds != null && <span className="text-muted-foreground/70"> {result.seconds.toFixed(1)} s</span>}
      </>
    )
  ) : (
    <>Snap the sleeve label and the fields below fill themselves.<span className="max-sm:hidden"> Front and back read better together.</span></>
  )

  return (
    // a frame on a computer, where photos can be dropped on it; none on a phone
    <div
      className={cn('rounded-lg transition-colors sm:border sm:border-dashed sm:p-3', over && 'border-primary bg-primary/5')}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void add(e.dataTransfer.files)
      }}
    >
      <div className="flex gap-2">
        {touch && (
          <Button type="button" size="sm" className="max-sm:flex-1 coarse:h-11" disabled={full} onClick={() => camera.current?.click()}>
            <Camera className="mr-2 h-4 w-4" />{more ? 'Another photo' : 'Take a photo'}
          </Button>
        )}
        <Button type="button" size="sm" variant={touch ? 'outline' : 'default'} className="max-sm:flex-1 coarse:h-11" disabled={full} onClick={() => files.current?.click()}>
          <ImagePlus className="mr-2 h-4 w-4" />{touch ? 'Gallery' : more ? 'Add another photo' : 'Photo of the sleeve'}
        </Button>
      </div>

      <div className="mt-2 flex items-center gap-2">
        {photos.map((p) => (
          <span key={p.id} className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md border bg-muted">
            {p.thumb ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.thumb} alt="Sleeve photo" className="h-full w-full object-cover" />
            ) : (
              <ImageIcon className="m-auto mt-2.5 h-4 w-4 text-muted-foreground" />
            )}
            <button
              type="button"
              aria-label="Remove photo"
              className="absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-bl bg-background/85 text-muted-foreground hover:text-foreground"
              onClick={() => remove(p.id)}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <p className="min-w-0 flex-1 text-xs text-muted-foreground" aria-live="polite">{status}</p>
      </div>

      {result?.text && !reading && (
        <details className="mt-1.5 text-xs">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Text on the label</summary>
          <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-line rounded bg-muted/60 p-2 font-mono text-[11px] leading-relaxed">{result.text}</p>
        </details>
      )}

      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
      <input ref={files} type="file" accept="image/*,.heic,.heif" multiple hidden onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
    </div>
  )
}
