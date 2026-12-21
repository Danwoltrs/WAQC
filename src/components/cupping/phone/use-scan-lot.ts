'use client'

import { useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { isLotId } from '@/lib/cupping/card-qr'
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
}): void {
  const { samples, loading, phone, setActiveId, onMissing, failed = false } = opts
  const router = useRouter()
  const params = useSearchParams()
  const done = useRef(false)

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
        onMissing()
        openDefault()
      }
    } else if (!isLotId(lot)) {
      openDefault()
    }
    router.replace('/cupping')
  }, [loading, samples, phone, params, router, setActiveId, onMissing, failed])
}
