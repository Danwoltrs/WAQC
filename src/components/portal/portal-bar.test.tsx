// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { BAR_COMPACT_ABOVE, BAR_EXPAND_BELOW, nextCompact, PortalBarControls, usePortalBar } from './portal-bar'
import { PortalProvider } from './portal-context'
import { PortalTopNav } from './portal-top-nav'
import { PORTAL_NAV } from './portal-nav'

afterEach(() => {
  cleanup()
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
})

const scrollTo = (y: number) => act(() => {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
  window.dispatchEvent(new Event('scroll'))
})

describe('nextCompact', () => {
  it('turns slim past the upper edge and full again only above the lower one', () => {
    expect(nextCompact(false, BAR_COMPACT_ABOVE)).toBe(false)
    expect(nextCompact(false, BAR_COMPACT_ABOVE + 1)).toBe(true)
    expect(nextCompact(true, BAR_COMPACT_ABOVE - 10)).toBe(true)
    expect(nextCompact(true, BAR_EXPAND_BELOW)).toBe(false)
  })
})

/** The shell's wiring, without the data: bar, slot and a page that repeats its search in it. */
function Harness() {
  const bar = usePortalBar()
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [q, setQ] = useState('')
  const search = <input type="search" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
  return (
    <PortalProvider value={{ me: {} as any, company: {} as any, switchCompany: () => {}, fetch: fetch, barSlot: slot, compact: bar.compact }}>
      <div ref={bar.stickyRef}>
        <PortalTopNav pathname="/portal/certificates" items={PORTAL_NAV.slice(0, 3)} companyId="c1" logoUrl={null}
          companies={[{ id: 'c1', name: 'Roastery One' }]} onSwitchCompany={() => {}} onSignOut={() => {}}
          compact={bar.compact} slotRef={setSlot} />
      </div>
      <main>
        {search}
        <PortalBarControls>{search}</PortalBarControls>
      </main>
    </PortalProvider>
  )
}

const inBar = () => document.querySelector('[data-portal-bar-slot] input')

describe('the slim bar', () => {
  it("carries the page's controls only once the page has scrolled down", () => {
    render(<Harness />)
    expect(inBar()).toBeNull()
    scrollTo(BAR_COMPACT_ABOVE + 40)
    expect(inBar()).not.toBeNull()
    scrollTo(0)
    expect(inBar()).toBeNull()
  })

  it("both copies work on the page's one state", () => {
    render(<Harness />)
    scrollTo(BAR_COMPACT_ABOVE + 40)
    fireEvent.change(inBar()!, { target: { value: 'OFI' } })
    const boxes = screen.getAllByLabelText('Search') as HTMLInputElement[]
    expect(boxes.map((b) => b.value)).toEqual(['OFI', 'OFI'])
  })

  it('stays slim while focus is in it, even when the page gets short, and opens again on leaving', () => {
    render(<Harness />)
    scrollTo(BAR_COMPACT_ABOVE + 40)
    const box = inBar() as HTMLInputElement
    act(() => box.focus())
    scrollTo(0)
    expect(inBar()).toBe(box)
    expect(document.activeElement).toBe(box)
    act(() => box.blur())
    expect(inBar()).toBeNull()
  })

  it('hides the company switcher while slim, to leave room for the controls', () => {
    render(<PortalTopNav pathname="/portal" items={PORTAL_NAV.slice(0, 1)} companyId="c1" logoUrl={null} compact
      companies={[{ id: 'c1', name: 'One' }, { id: 'c2', name: 'Two' }]} onSwitchCompany={() => {}} onSignOut={() => {}} />)
    expect(screen.queryByRole('combobox', { name: 'Company' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy()
  })
})
