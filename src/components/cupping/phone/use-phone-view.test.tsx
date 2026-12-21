import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FULL_PAGE_KEY, usePhoneView } from './use-phone-view'

/** jsdom has no matchMedia: answer every query as a wide or a narrow screen. */
function screenIsWide(wide: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (q: string) => ({ matches: wide, media: q, addEventListener() {}, removeEventListener() {} }),
  })
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'matchMedia')
})

describe('usePhoneView', () => {
  it('opens the phone view on a phone-sized screen', () => {
    screenIsWide(false)
    const { result } = renderHook(() => usePhoneView())
    expect(result.current.phone).toBe(true)
    expect(result.current.wide).toBe(false)
    expect(result.current.fullPage).toBe(false)
  })

  it('remembers the full page on this device', () => {
    screenIsWide(false)
    const first = renderHook(() => usePhoneView())
    act(() => first.result.current.setFullPage(true))
    expect(first.result.current.phone).toBe(false)
    expect(first.result.current.fullPage).toBe(true)
    expect(localStorage.getItem(FULL_PAGE_KEY)).toBe('1')
    first.unmount()

    const again = renderHook(() => usePhoneView())
    expect(again.result.current.fullPage).toBe(true)
    expect(again.result.current.phone).toBe(false)

    act(() => again.result.current.setFullPage(false))
    expect(localStorage.getItem(FULL_PAGE_KEY)).toBeNull()
    expect(again.result.current.phone).toBe(true)
  })

  it('never shows the phone view on a wide screen', () => {
    screenIsWide(true)
    const { result } = renderHook(() => usePhoneView())
    expect(result.current.wide).toBe(true)
    expect(result.current.phone).toBe(false)
  })
})
