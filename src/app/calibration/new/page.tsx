'use client'

import { Suspense } from 'react'
import { MainLayout } from '@/components/layout/main-layout'
import { NewFromVisit } from '@/components/calibration/staff/new-from-visit'

export default function NewCalibrationFromVisitPage() {
  return (
    <MainLayout>
      <Suspense fallback={null}>
        <NewFromVisit />
      </Suspense>
    </MainLayout>
  )
}
