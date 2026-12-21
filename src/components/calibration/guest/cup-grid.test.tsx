import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { CalibrationDefect } from '@/lib/calibration/types'
import { CupGrid } from './cup-grid'

const phenol = { name: 'Phenol', max_intensity: 3, increment: 1, taint_range: { min: 1, max: 2 } } as unknown as CalibrationDefect

function setup(props: Partial<React.ComponentProps<typeof CupGrid>> = {}) {
  const onChange = vi.fn()
  render(<CupGrid cups={5} layout="row" defects={[phenol]} value={[]} onChange={onChange} {...props} />)
  fireEvent.click(screen.getByRole('button', { name: /^Cup 1/ }))
  return onChange
}
const openPhenol = () => fireEvent.click(screen.getByRole('button', { name: 'Phenol' }))

describe('CupGrid', () => {
  it('offers the add-defect cell by default', () => {
    setup()
    expect(screen.getByRole('button', { name: 'Add a defect' })).toBeInTheDocument()
  })

  it('hides the add-defect cell when allowAdd is false', () => {
    setup({ allowAdd: false })
    expect(screen.queryByRole('button', { name: 'Add a defect' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Phenol' })).toBeInTheDocument()
  })

  it('offers whole intensities by default', () => {
    setup()
    openPhenol()
    const group = screen.getByRole('group', { name: 'Phenol: Intensity' })
    const names = within(group).getAllByRole('button').map((b) => b.textContent)
    expect(names).toEqual(['1', '2', '3'])
  })

  it('offers the given intensities, eight to a line', () => {
    const onChange = setup({ intensityOptions: () => Array.from({ length: 40 }, (_, k) => (k + 1) * 0.25) })
    openPhenol()
    const group = screen.getByRole('group', { name: 'Phenol: Intensity' })
    expect(within(group).getAllByRole('button')).toHaveLength(40)
    expect(group.style.gridTemplateColumns).toBe('repeat(8, minmax(0, 1fr))')
    fireEvent.click(within(group).getByText('2.25'))
    expect(onChange).toHaveBeenLastCalledWith([{ cup: 1, defect: 'Phenol', intensity: 2.25 }])
  })
})
