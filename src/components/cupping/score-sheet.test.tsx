import { describe, it, expect } from 'vitest'
import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import type { AttributeScaleType } from '@/types/attribute-scales'
import { ScoreSheet, type ScoreSheetItem } from './score-sheet'

const TEXT = { done: 'Done', previous: 'Previous attribute', next: 'Next attribute', yes: 'Yes', no: 'No', notScored: 'Not scored' }
const ATTRS: { key: string; scale: AttributeScaleType }[] = [
  { key: 'Flavor', scale: { type: 'numeric', min: 1, max: 7, increment: 0.5 } },
  { key: 'Bebida', scale: { type: 'wording', options: [{ label: 'Soft', value: 8, display_order: 0 }, { label: 'Rio', value: 5, display_order: 1 }] } },
  { key: 'Clean', scale: { type: 'boolean' } },
]

function Harness({ start = 0 }: { start?: number }) {
  const [index, setIndex] = useState<number | null>(start)
  const [values, setValues] = useState<Record<string, number | null>>({})
  const items: ScoreSheetItem[] = ATTRS.map((a) => ({ key: a.key, label: a.key, scale: a.scale, value: values[a.key] ?? null }))
  return (
    <>
      <ScoreSheet items={items} index={index} onIndexChange={setIndex} onChange={(k, v) => setValues((p) => ({ ...p, [k]: v }))} format={(n) => String(n).replace('.', ',')} text={TEXT} />
      <output data-testid="out">{JSON.stringify(values)}</output>
      <output data-testid="index">{String(index)}</output>
    </>
  )
}

const out = () => JSON.parse(screen.getByTestId('out').textContent ?? '{}')

describe('ScoreSheet', () => {
  it('takes a typed comma decimal and snaps it to a quarter point', () => {
    render(<Harness />)
    const box = screen.getByRole('textbox', { name: 'Flavor' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: '3,2' } })
    expect(out()).toEqual({ Flavor: 3.25 })
    fireEvent.change(box, { target: { value: '9' } })
    fireEvent.blur(box)
    expect(out()).toEqual({ Flavor: 7 })
  })

  it('moves between attributes with the arrows and Enter, and closes with Done', () => {
    render(<Harness />)
    expect(screen.getByRole('button', { name: 'Previous attribute' }).hasAttribute('disabled')).toBe(true)
    const box = screen.getByRole('textbox', { name: 'Flavor' })
    fireEvent.change(box, { target: { value: '4,5' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(screen.getByRole('heading').textContent).toBe('Bebida')
    fireEvent.click(screen.getByRole('button', { name: 'Bebida +' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next attribute' }))
    expect(screen.getByRole('heading').textContent).toBe('Clean')
    expect(screen.getByRole('button', { name: 'Next attribute' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    expect(out()).toEqual({ Flavor: 4.5, Bebida: 6.5, Clean: 10 })
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.getByTestId('index').textContent).toBe('null')
  })

  it('steps a word scale in quarter points and shows the nearest word', () => {
    render(<Harness start={1} />)
    fireEvent.click(screen.getByRole('button', { name: 'Soft' }))
    fireEvent.click(screen.getByRole('button', { name: 'Bebida −' }))
    expect(out()).toEqual({ Bebida: 7.75 })
    expect(screen.getByText('Soft', { selector: 'p' })).toBeTruthy()
  })
})
