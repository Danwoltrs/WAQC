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
}): void {
  const { samples, loading, phone, setActiveId, onMissing } = opts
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
    if (isLotId(lot)) {
      const wanted = lot.toLowerCase()
      const found = samples.find(s => s.id.toLowerCase() === wanted)
      if (found) setActiveId(found.id)
      else onMissing()
    }
    router.replace('/cupping')
  }, [loading, samples, phone, params, router, setActiveId, onMissing])
}
