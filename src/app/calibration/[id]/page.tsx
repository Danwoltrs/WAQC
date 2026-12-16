'use client'

import { use } from 'react'
import { MainLayout } from '@/components/layout/main-layout'
import { SessionDetailView } from '@/components/calibration/staff/session-detail'

export default function CalibrationSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return (
    <MainLayout>
      <SessionDetailView id={id} />
    </MainLayout>
  )
}
