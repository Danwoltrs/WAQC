'use client'

import { useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { isLotId } from '@/lib/cupping/card-qr'
import { findCvaSession as defaultFindCvaSession } from '@/lib/cupping/lot-lookup'
import { openingLotId, type PhoneLotSource } from './lab-card-store'

/**
 * Picks the opening lot once per page mount, the first time the queue has loaded:
 * the lot a scanned card names (`?lot=`), else the newest table on the phone.
 */
export function useScanLot(opts: {
  samples: PhoneLotSource[]
  loading: boolean
  phone: boolean
  setActiveId: (id: string) => void
  onMissing: () => void
  /** The queue failed to load: a scanned lot is not "missing", the page shows its own error. */
  failed?: boolean
  /** Which specialty (CVA) session holds a lot the commodity queue lacks; null when none. */
  findCvaSession?: (lotId: string) => Promise<string | null>
}): void {
  const { samples, loading, phone, setActiveId, onMissing, failed = false, findCvaSession = defaultFindCvaSession } = opts
  const router = useRouter()
  const params = useSearchParams()
  const done = useRef(false)
  // Drops a late lookup answer after unmount. The effect cleanup must not do this:
  // the effect re-runs when the queue changes identity, and the lookup runs once.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (loading || done.current) return
    done.current = true
    const lot = params.get('lot')
    if (lot === null) {
      if (phone) {
        const id = openingLotId(samples)
        if (id) setActiveId(id)
      }
      return
    }
    // A missed or invalid scan lands where a normal phone open lands.
    const openDefault = () => {
      if (!phone) return
      const id = openingLotId(samples)
      if (id) setActiveId(id)
    }
    if (isLotId(lot) && !failed) {
      const wanted = lot.toLowerCase()
      const found = samples.find(s => s.id.toLowerCase() === wanted)
      if (found) setActiveId(found.id)
      else {
        // Specialty lots are never in the commodity queue: ask before calling it missing.
        openDefault()
        findCvaSession(wanted).then(
          sessionId => {
            if (!mounted.current) return
            if (sessionId) {
              router.replace(`/cupping/cva/${sessionId}?lot=${wanted}`)
            } else {
              onMissing()
              router.replace('/cupping')
            }
          },
          () => {
            if (!mounted.current) return
            onMissing()
            router.replace('/cupping')
          },
        )
        return
      }
    } else if (!isLotId(lot)) {
      openDefault()
    }
    router.replace('/cupping')
  }, [loading, samples, phone, params, router, setActiveId, onMissing, failed, findCvaSession])
}
