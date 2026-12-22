'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { LoginForm } from '@/components/auth/login-form'
import { QCAccessMessage } from '@/components/dashboard/qc-access-message'
import { TodayView } from '@/components/dashboard/today-view'
import { MainLayout } from '@/components/layout/main-layout'
import { useAuth } from '@/components/providers/auth-provider'

/** `/?lab=<id>`: another laboratory's day, for Santos staff. The server decides who gets it. */
function Today() {
  return <TodayView labId={useSearchParams().get('lab')} />
}

export default function Home() {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    )
  }

  if (!user) {
    return <LoginForm />
  }

  // Show QC access message for users who have no role assigned
  if (profile && !profile.qc_role) {
    return <QCAccessMessage />
  }

  return (
    <MainLayout fullWidth>
      <Suspense fallback={null}>
        <Today />
      </Suspense>
    </MainLayout>
  )
}
