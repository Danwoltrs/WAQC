'use client'

import { useCallback, useEffect, useState } from 'react'

interface Answer<T> {
  url: string
  data: T | null
  error: string | null
}

/**
 * One dashboard address, kept fresh: reloaded on demand and when the user comes
 * back to the tab. Old numbers stay on screen during a reload of the same
 * address. Another address (a lab, a period) starts empty, and a late answer to
 * the one before it is dropped.
 */
export function useDashboardData<T>(url: string): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [answer, setAnswer] = useState<Answer<T>>({ url, data: null, error: null })
  const [turn, setTurn] = useState(0)
  const [loading, setLoading] = useState(true)
  const reload = useCallback(() => setTurn((n) => n + 1), [])

  useEffect(() => {
    let current = true
    const controller = new AbortController()
    setLoading(true)
    ;(async () => {
      try {
        const res = await fetch(url, { signal: controller.signal, cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = (await res.json()) as T
        if (current) setAnswer({ url, data, error: null })
      } catch {
        if (current) {
          setAnswer((prev) => ({ url, data: prev.url === url ? prev.data : null, error: 'Could not load the numbers.' }))
        }
      } finally {
        if (current) setLoading(false)
      }
    })()
    return () => {
      current = false
      controller.abort()
    }
  }, [url, turn])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload])

  const mine = answer.url === url
  return { data: mine ? answer.data : null, error: mine ? answer.error : null, loading: loading || !mine, reload }
}
