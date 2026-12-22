'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/components/providers/auth-provider'
import { buildLabScope, readsAllLabs } from '@/lib/auth/lab-scope'
import { supabase } from '@/lib/supabase'

export interface LabOption { id: string; label: string }

interface LabRow { id: string; name: string; city: string | null; type: string | null }

/** "Santos", "Buenaventura", "Guatemala": the city reads better than the registered company name. */
const labLabel = (lab: LabRow): string => lab.city?.trim().replace(/\s+city$/i, '') || lab.name

/**
 * The laboratories the signed-in user may read, by the rule of src/lib/auth/lab-scope.ts: HQ staff,
 * global admins and users with no laboratory read every lab; anyone else their own only, and then
 * no Lab filter is offered (`readsAll` false), as on the QC Samples page. The server applies the
 * same rule to `?lab=`, so this list only decides what the filter offers.
 */
export function useReadableLabs(): { labs: LabOption[]; readsAll: boolean; ownLabId: string | null } {
  const { profile } = useAuth()
  const [rows, setRows] = useState<LabRow[]>([])

  useEffect(() => {
    let live = true
    ;(async () => {
      const { data, error } = await supabase.from('laboratories').select('id, name, city, type').order('name')
      if (!live) return
      if (error) console.error('[ss-tracker] laboratories:', error.message)
      setRows((data ?? []) as LabRow[])
    })()
    return () => { live = false }
  }, [])

  const ownLabId = profile?.laboratory_id ?? null
  const ownType = rows.find(l => l.id === ownLabId)?.type
  const readsAll = !!profile && readsAllLabs(buildLabScope(profile, ownType))
  return { labs: rows.map(l => ({ id: l.id, label: labLabel(l) })), readsAll, ownLabId }
}
