import React from 'react'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, renderHook, act } from '@testing-library/react'
import { SsHoverCard, estimateHoverHeight, hoverCardPlacement, clampHoverLeft } from './ss-hover-card'
import { useHoverCard } from './use-hover-card'
import { ssRow } from '@/lib/ss-tracker/__fixtures__/ss-row'

const rect = (top: number, bottom: number) => ({ top, bottom }) as DOMRect
const anchor = { top: 100, left: 50, placement: 'below' as const }

afterEach(() => vi.useRealTimers())

describe('hoverCardPlacement', () => {
  it('goes below the row, 4 px under it, when it fits', () => {
    expect(hoverCardPlacement(rect(100, 132), 800, 200)).toEqual({ top: 136, placement: 'below' })
  })
  it('goes above the row when it does not fit below', () => {
    expect(hoverCardPlacement(rect(700, 732), 800, 200)).toEqual({ top: 496, placement: 'above' })
  })
  it('never starts above 8 px', () => {
    expect(hoverCardPlacement(rect(50, 82), 100, 400).top).toBe(8)
  })
})

describe('estimateHoverHeight and clampHoverLeft', () => {
  it('adds 52 per rejected and 38 per approved PSS', () => {
    const row = ssRow({ pss: [
      { certificateNumber: 'A', rejected: true, cuppedOn: null, decidedOn: null, reason: 'x' },
      { certificateNumber: 'B', rejected: false, cuppedOn: null, decidedOn: null, reason: null },
    ] })
    expect(estimateHoverHeight(row)).toBe(150 + 52 + 38)
  })
  it('keeps the 380 px card inside the window', () => {
    expect(clampHoverLeft(900, 1000)).toBe(612)
    expect(clampHoverLeft(-5, 1000)).toBe(8)
  })
})

describe('SsHoverCard', () => {
  it('shows nothing without a row', () => {
    const { container } = render(<SsHoverCard row={null} anchor={anchor} today="2026-12-21" />)
    expect(container).toBeEmptyDOMElement()
  })
  it('summarises a 3-PSS row with the rejection reasons', () => {
    const row = ssRow({
      approvedOnNth: 3,
      pss: [
        { certificateNumber: 'R-SAG-1/26', rejected: true, cuppedOn: '2026-12-01', decidedOn: '2026-12-02', reason: 'Phenolic' },
        { certificateNumber: 'R-SAG-2/26', rejected: true, cuppedOn: '2026-12-05', decidedOn: '2026-12-06', reason: 'Fermented' },
        { certificateNumber: 'SAG-3/26', rejected: false, cuppedOn: '2026-12-12', decidedOn: '2026-12-13', reason: null },
      ],
    })
    render(<SsHoverCard row={row} anchor={anchor} today="2026-12-21" />)
    const card = screen.getByRole('tooltip')
    expect(card).toHaveTextContent('PSS · Approved on 3rd sample')
    expect(card).toHaveTextContent('Phenolic')
    expect(card).toHaveTextContent('Fermented')
    expect(card).toHaveTextContent('Cupped 12/12 · approved 13/12')
    expect(card).toHaveTextContent('SS 0/3 received · Not asked')
    expect(card.className).toContain('pointer-events-none')
    expect(card.textContent).not.toMatch(/SAN-/)
  })

  it('prints every reason a rejected PSS was rejected for, in full (the drawer shows the same line)', () => {
    const reasons = 'Moisture 12.9% (max 12.5%); Screen 17/18 below 80%; Phenolic cup'
    const row = ssRow({
      approvedOnNth: 2,
      pss: [
        { certificateNumber: 'R-SAG-1/26', rejected: true, cuppedOn: null, decidedOn: '2026-12-02', reason: reasons },
        { certificateNumber: 'SAG-2/26', rejected: false, cuppedOn: null, decidedOn: '2026-12-13', reason: null },
      ],
    })
    render(<SsHoverCard row={row} anchor={anchor} today="2026-12-21" />)
    const line = screen.getByText(reasons)
    expect(line.className).toContain('text-red-600')
    expect(line.className).not.toContain('truncate')
  })
})

describe('useHoverCard', () => {
  it('shows the row after 400 ms of rest, restarts on another row, hides on leave and scroll', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useHoverCard())
    act(() => result.current.onHover('a', rect(0, 32)))
    act(() => { vi.advanceTimersByTime(399) })
    expect(result.current.shown).toBeNull()
    act(() => result.current.onHover('b', rect(32, 64)))
    act(() => { vi.advanceTimersByTime(399) })
    expect(result.current.shown).toBeNull()
    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current.shown?.rowKey).toBe('b')
    act(() => result.current.onHover(null, null))
    expect(result.current.shown).toBeNull()
    act(() => result.current.onHover('a', rect(0, 32)))
    act(() => { vi.advanceTimersByTime(400) })
    expect(result.current.shown?.rowKey).toBe('a')
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(result.current.shown).toBeNull()
  })
})
