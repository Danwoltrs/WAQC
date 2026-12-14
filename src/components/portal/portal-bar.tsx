'use client'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { usePortal } from './portal-context'

/**
 * The portal's menu stays at the top of the window. Once the page scrolls
 * down it turns into a slim bar that also carries the page's own controls
 * (search, period), and each table's header row stays pinned under it.
 */

/** The bar turns slim past this many pixels of scroll... */
export const BAR_COMPACT_ABOVE = 80
/** ...and full again only above this, so it does not flicker at the edge. */
export const BAR_EXPAND_BELOW = 24

export function nextCompact(wasCompact: boolean, scrollY: number): boolean {
  return wasCompact ? scrollY > BAR_EXPAND_BELOW : scrollY > BAR_COMPACT_ABOVE
}

/** A table box: scrolls sideways on small screens only, so its header row can stay pinned on the desktop. */
export const PORTAL_TABLE_BOX = 'rounded-[10px] border-[0.5px] border-black/10 bg-[#F9F9FA] px-6 py-3 max-lg:overflow-x-auto'

/** A header cell that stays pinned under the bar while the table scrolls by. */
export const PINNED_TH = 'lg:sticky lg:top-[var(--portal-sticky-top,0px)] lg:z-10 bg-[#F9F9FA]'

/**
 * Whether the bar is slim, and the height of everything pinned at the top
 * (the staff banner and the bar), for the table headers to sit under.
 * The bar stays slim while focus is in it: a search that shortens the page
 * must not pull the box out from under the person typing.
 */
export function usePortalBar() {
  const [scrolled, setScrolled] = useState(false)
  const [barFocused, setBarFocused] = useState(false)
  const [stickyTop, setStickyTop] = useState(0)
  const [stickyEl, setStickyEl] = useState<HTMLElement | null>(null)

  useEffect(() => {
    const onScroll = () => setScrolled((was) => nextCompact(was, window.scrollY))
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!stickyEl) return
    const measure = () => setStickyTop(stickyEl.offsetHeight)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(stickyEl)
    return () => observer.disconnect()
  }, [stickyEl])

  // DOM focus events, not React's: the controls are portalled in, so React
  // bubbles their events through the page, never through the bar.
  useEffect(() => {
    if (!stickyEl) return
    const inSlot = (el: EventTarget | null) => el instanceof Element && !!el.closest('[data-portal-bar-slot]')
    const onIn = (e: FocusEvent) => { if (inSlot(e.target)) setBarFocused(true) }
    const onOut = (e: FocusEvent) => { if (!inSlot(e.relatedTarget)) setBarFocused(false) }
    stickyEl.addEventListener('focusin', onIn)
    stickyEl.addEventListener('focusout', onOut)
    return () => {
      stickyEl.removeEventListener('focusin', onIn)
      stickyEl.removeEventListener('focusout', onOut)
    }
  }, [stickyEl])

  return { compact: scrolled || barFocused, stickyTop, stickyRef: setStickyEl }
}

/**
 * A page's controls, repeated in the slim bar while it is slim. Both copies
 * work on the same state; the page's own copy has scrolled out of view.
 */
export function PortalBarControls({ children }: { children: ReactNode }) {
  const { barSlot, compact } = usePortal()
  if (!compact || !barSlot) return null
  return createPortal(children, barSlot)
}
