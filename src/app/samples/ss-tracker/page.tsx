import { MainLayout } from '@/components/layout/main-layout'
import { SsTrackerPage } from '@/components/ss-tracker/ss-tracker-page'

export default function SsTrackerRoute() {
  return (
    <MainLayout fullWidth>
      <SsTrackerPage />
    </MainLayout>
  )
}
