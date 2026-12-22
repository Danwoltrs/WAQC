/**
 * Who is looking at the main page, and which laboratory's day they get.
 *
 * Everyone sees their own laboratory. Only Santos staff may open another one,
 * and then only to look. `resolveLabView` is not used here: it also lets
 * global admins of other laboratories through.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadLabScope, seesAllLabs } from '@/lib/auth/lab-scope'
import { isInternalStaff } from '@/lib/auth/sample-access'
import { loadHqLabId } from '@/lib/qc-settings/lab-row'
import { shortLabName } from '@/lib/reports/lab-activity-data'

export interface DashboardViewer {
  lab: { id: string; city: string; preCertCheck: boolean }
  /** Looking at a laboratory that is not their own: nothing may be changed. */
  readOnly: boolean
  canSeeAllLabs: boolean
}

export interface LabRow {
  id: string
  name: string
  city: string | null
  country: string | null
}

/** What a laboratory is called on screen: its city, else its short name. Never the legal name. */
export function labCity(lab: Pick<LabRow, 'name' | 'city' | 'country'>): string {
  return lab.city?.trim() || shortLabName(lab.name, lab.country)
}

/**
 * The viewer and the laboratory they get. Null when they are not internal
 * staff (the route answers 403). Throws on a failed read, so an error never
 * looks like "no laboratory". A user bound to no laboratory works in Santos.
 */
export async function loadDashboardViewer(
  db: SupabaseClient,
  userId: string,
  requestedLabId: string | null,
): Promise<DashboardViewer | null> {
  const scope = await loadLabScope(db, userId)
  if (!(await isInternalStaff(db, userId))) return null

  const { data, error } = await (db as any).from('laboratories').select('id, name, city, country, pre_cert_check')
  if (error) throw new Error(`Could not load the laboratories: ${error.message ?? String(error)}`)
  const labs = (data ?? []) as Array<LabRow & { pre_cert_check: boolean | null }>

  const canSeeAllLabs = seesAllLabs(scope, true)
  const ownId = scope.ownLabId ?? (await loadHqLabId(db))
  const asked = canSeeAllLabs && requestedLabId !== ownId ? labs.find((l) => l.id === requestedLabId) : undefined
  const lab = asked ?? labs.find((l) => l.id === ownId)
  if (!lab) throw new Error('The laboratory of this user could not be found')

  return {
    lab: { id: lab.id, city: labCity(lab), preCertCheck: lab.pre_cert_check === true },
    readOnly: !!asked,
    canSeeAllLabs,
  }
}
