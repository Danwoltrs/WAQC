import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { AttributeWithScale } from '@/types/cupping-templates'
import { AttributeInput } from './attribute-input'

const body = { attribute: 'Body', scale: { type: 'numeric', min: 0, max: 10, increment: 0.25 } } as AttributeWithScale

describe('AttributeInput outOfSpec', () => {
  it('marks an out-of-spec score', () => {
    render(<AttributeInput attribute={body} value={5} onChange={() => {}} outOfSpec />)
    const box = screen.getByRole('textbox', { name: 'Body' })
    expect(box).toHaveAttribute('aria-invalid', 'true')
    expect(box.className).toContain('text-[#ef4444]')
  })

  it('leaves the score as it was without the prop', () => {
    render(<AttributeInput attribute={body} value={5} onChange={() => {}} />)
    const box = screen.getByRole('textbox', { name: 'Body' })
    expect(box).not.toHaveAttribute('aria-invalid')
    expect(box.className).not.toContain('text-[#ef4444]')
  })

  it('reddens the chosen yes/no pill', () => {
    const yn = { attribute: 'Clean', scale: { type: 'boolean', trueValue: 10, falseValue: 0 } } as unknown as AttributeWithScale
    render(<AttributeInput attribute={yn} value={0} onChange={() => {}} outOfSpec />)
    expect(screen.getByRole('button', { name: 'No' }).className).toContain('text-[#ef4444]')
    expect(screen.getByRole('button', { name: 'Yes' }).className).not.toContain('text-[#ef4444]')
  })
})
