'use client'

import { Suspense } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { CvaJourney } from '@/components/cupping/cva/CvaJourney'
import { isLotId } from '@/lib/cupping/card-qr'

function CvaSessionScreen() {
  const params = useParams<{ sessionId: string }>()
  const searchParams = useSearchParams()
  const sessionId = params?.sessionId
  if (!sessionId) return null
  const lot = searchParams?.get('lot')
  return <CvaJourney sessionId={sessionId} initialLotId={isLotId(lot) ? lot.toLowerCase() : null} />
}

export default function CvaSessionPage() {
  return (
    <Suspense fallback={null}>
      <CvaSessionScreen />
    </Suspense>
  )
}
