import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('./api', () => ({ staffApi: vi.fn(async () => ({ text: '', unsure: [] })) }))
import { SampleDialog, emptySampleText } from './sample-dialogs'

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} }) as never
})

describe('SampleDialog kept photos', () => {
  const setup = () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onRemoveKept = vi.fn().mockResolvedValue(undefined)
    const initial = { ...emptySampleText(), name: 'Lot A' }
    render(
      <SampleDialog open onOpenChange={() => {}} title="Lot 1" initial={initial}
        onSubmit={onSubmit} kept={[{ id: 'p1', url: 'https://x/p1.jpg' }]} onRemoveKept={onRemoveKept} />,
    )
    return { onSubmit, onRemoveKept, initial }
  }

  it('shows kept photos with a remove button', () => {
    const { onRemoveKept } = setup()
    expect(document.querySelector('img[src="https://x/p1.jpg"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /remove kept photo/i }))
    expect(onRemoveKept).toHaveBeenCalledWith('p1')
  })

  it('gives the kept-photo remove button a bigger tap target on touch screens', () => {
    setup()
    expect(screen.getByRole('button', { name: /remove kept photo/i }).className).toContain('coarse:h-7 coarse:w-7')
  })

  it('submits the values and no new photos', async () => {
    const { onSubmit, initial } = setup()
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(initial, []))
  })

  it('shows an error when removing a kept photo fails', async () => {
    const onRemoveKept = vi.fn().mockRejectedValue(new Error('Nope'))
    render(
      <SampleDialog open onOpenChange={() => {}} title="Lot 1" initial={emptySampleText()}
        onSubmit={vi.fn()} kept={[{ id: 'p1', url: 'https://x/p1.jpg' }]} onRemoveKept={onRemoveKept} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /remove kept photo/i }))
    expect(await screen.findByText('Nope')).toBeTruthy()
  })
})
