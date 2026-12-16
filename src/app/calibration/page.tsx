'use client'

import { MainLayout } from '@/components/layout/main-layout'
import { SessionList } from '@/components/calibration/staff/session-list'

export default function CalibrationPage() {
  return (
    <MainLayout>
      <SessionList />
    </MainLayout>
  )
}
