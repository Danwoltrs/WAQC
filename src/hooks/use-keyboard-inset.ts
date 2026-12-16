'use client'

import { useEffect, useState } from 'react'

/**
 * How far the on-screen keyboard reaches up from the bottom of the layout
 * viewport, in CSS pixels; 0 when it is closed or the browser shrinks the
 * page for it. A panel fixed to the bottom sets `bottom` to this to stay
 * above the keyboard on phones.
 */
export function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!active || !vv) {
      setInset(0)
      return
    }
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [active])
  return inset
}
