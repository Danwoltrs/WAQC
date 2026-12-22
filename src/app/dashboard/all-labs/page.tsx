import { redirect } from 'next/navigation'
import { AllLabsView } from '@/components/dashboard/all-labs-view'
import { MainLayout } from '@/components/layout/main-layout'
import { loadDashboardViewer } from '@/lib/dashboard/viewer'
import { createClient } from '@/lib/supabase-server'

export const dynamic = 'force-dynamic'

/** Every laboratory's results. Santos staff only: anyone else lands on their own day. */
export default async function AllLabsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const viewer = user ? await loadDashboardViewer(supabase as any, user.id, null) : null
  if (!viewer?.canSeeAllLabs) redirect('/')

  return (
    <MainLayout fullWidth>
      <AllLabsView ownLabId={viewer.lab.id} />
    </MainLayout>
  )
}
