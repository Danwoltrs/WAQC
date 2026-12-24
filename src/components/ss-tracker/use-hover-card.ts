import { useCallback, useEffect, useRef, useState } from 'react'

export const HOVER_DELAY_MS = 400

/**
 * The row the hover card is for: set only after the pointer has rested on it for 400 ms. A move to
 * another row restarts the wait; leaving, or any scroll, hides the card. `onHover` is stable, so the
 * memo'd table does not re-render while the pointer moves.
 */
export function useHoverCard() {
  const [shown, setShown] = useState<{ rowKey: string; rect: DOMRect } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])

  const hide = useCallback(() => {
    cancel()
    setShown(null)
  }, [cancel])

  const onHover = useCallback((rowKey: string | null, rect: DOMRect | null) => {
    cancel()
    if (!rowKey || !rect) {
      setShown(null)
      return
    }
    timer.current = setTimeout(() => {
      timer.current = null
      setShown({ rowKey, rect })
    }, HOVER_DELAY_MS)
  }, [cancel])

  // Scrolling anywhere (the table's container, the page) hides the card; capture catches scrolls that do not bubble.
  useEffect(() => {
    window.addEventListener('scroll', hide, true)
    return () => {
      window.removeEventListener('scroll', hide, true)
      cancel()
    }
  }, [hide, cancel])

  return { shown, onHover, hide }
}
