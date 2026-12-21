import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('./api', () => ({ staffApi: vi.fn(async () => ({ text: '', unsure: [] })) }))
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
