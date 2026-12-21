'use client'

import { useCallback, useEffect, useState } from 'react'
import { useWide } from '@/components/calibration/guest/shell'

/** '1' while this device prefers the computer layout on a phone-sized screen. */
export const FULL_PAGE_KEY = 'waqc:cupping:full-page'

export interface PhoneView {
  /** Show the phone view: a phone-sized screen that has not asked for the full page. */
  phone: boolean
  /** Calibration's breakpoint: at least 1024 px, or 880 px in landscape. */
  wide: boolean
  fullPage: boolean
  setFullPage: (on: boolean) => void
}

/**
 * Whether `/cupping` shows the phone view. Phone-sized screens open on it; the
 * Full page switch keeps the computer layout on this device until switched back.
 */
export function usePhoneView(): PhoneView {
  const wide = useWide()
  const [fullPage, setFull] = useState(false)

  useEffect(() => {
    try {
      setFull(localStorage.getItem(FULL_PAGE_KEY) === '1')
    } catch {
      // No storage: open on the phone view.
    }
  }, [])

  const setFullPage = useCallback((on: boolean) => {
    setFull(on)
    try {
      if (on) localStorage.setItem(FULL_PAGE_KEY, '1')
      else localStorage.removeItem(FULL_PAGE_KEY)
    } catch {
      // The choice holds until the page reloads.
    }
  }, [])

  return { phone: !wide && !fullPage, wide, fullPage, setFullPage }
}
