import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('./api', () => ({ staffApi: vi.fn(async () => ({ text: '', unsure: [] })) }))
const heicTo = vi.fn(async () => new Blob(['jpeg bytes'], { type: 'image/jpeg' }))
vi.mock('heic-to', () => ({ heicTo }))
import { SleevePhotos } from './sleeve-photos'

const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls[fn.mock.calls.length - 1][0]

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
  // jsdom has no createImageBitmap: the photo goes as it is
  delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap
})

describe('SleevePhotos onPhotos', () => {
  it('reports the photos on every change, removals included', async () => {
    const onPhotos = vi.fn()
    const { container } = render(<SleevePhotos onRead={() => 0} onPhotos={onPhotos} />)
    const input = container.querySelector('input[multiple]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } })
    await waitFor(() => expect(last(onPhotos)).toHaveLength(1))
    expect(last(onPhotos)[0].type).toBe('image/jpeg')
    expect(typeof last(onPhotos)[0].data).toBe('string')
    fireEvent.click(screen.getByRole('button', { name: /remove photo/i }))
    expect(last(onPhotos)).toEqual([])
  })
})

describe('SleevePhotos HEIC', () => {
  const pick = (file: File) => {
    const onPhotos = vi.fn()
    const { container } = render(<SleevePhotos onRead={() => 0} onPhotos={onPhotos} />)
    fireEvent.change(container.querySelector('input[multiple]') as HTMLInputElement, { target: { files: [file] } })
    return onPhotos
  }

  it('turns a HEIC the browser cannot open into a JPEG before it goes', async () => {
    heicTo.mockClear()
    const heic = new File(['heic bytes'], 'IMG_0001.HEIC', { type: 'image/heic' })
    const onPhotos = pick(heic)
    await waitFor(() => expect(last(onPhotos)).toHaveLength(1))
    expect(heicTo).toHaveBeenCalledWith(expect.objectContaining({ blob: heic, type: 'image/jpeg' }))
    expect(last(onPhotos)[0].type).toBe('image/jpeg')
  })

  it('knows a HEIC by its name when the browser gives no type', async () => {
    heicTo.mockClear()
    const onPhotos = pick(new File(['heic bytes'], 'label.heic', { type: '' }))
    await waitFor(() => expect(last(onPhotos)).toHaveLength(1))
    expect(heicTo).toHaveBeenCalledTimes(1)
    expect(last(onPhotos)[0].type).toBe('image/jpeg')
  })

  it('says so when a HEIC cannot be converted, and keeps nothing', async () => {
    heicTo.mockRejectedValueOnce(new Error('bad file'))
    const onPhotos = pick(new File(['heic bytes'], 'IMG_0002.heic', { type: 'image/heic' }))
    expect(await screen.findByText('Could not open that HEIC photo. Try a JPEG.')).toBeTruthy()
    expect(onPhotos).not.toHaveBeenCalled()
  })

  it('leaves a JPEG alone', async () => {
    heicTo.mockClear()
    const onPhotos = pick(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    await waitFor(() => expect(last(onPhotos)).toHaveLength(1))
    expect(heicTo).not.toHaveBeenCalled()
  })
})

describe('SleevePhotos max', () => {
  it('refuses a photo beyond the room left and says so', async () => {
    const onPhotos = vi.fn()
    const { container } = render(<SleevePhotos onRead={() => 0} onPhotos={onPhotos} max={0} />)
    const input = container.querySelector('input[multiple]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } })
    expect(await screen.findByText(/remove one first/i)).toBeTruthy()
    expect(onPhotos).not.toHaveBeenCalled()
  })
})
