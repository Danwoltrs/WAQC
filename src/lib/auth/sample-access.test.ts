import { describe, expect, it } from 'vitest'
import { canViewSamples, canViewSamplesProfile } from './sample-access'

describe('canViewSamplesProfile', () => {
  it('lets in every internal lab role, all of which carry view_samples', () => {
    for (const qc_role of [
      'lab_personnel', 'lab_finance_manager', 'lab_quality_manager', 'santos_hq_finance',
      'global_finance_admin', 'global_quality_admin', 'global_admin',
    ]) {
      expect(canViewSamplesProfile({ qc_role, is_global_admin: false })).toBe(true)
    }
  })

  it('keeps out portal accounts, internal roles without view_samples, and no profile', () => {
    for (const qc_role of ['client', 'supplier', 'buyer']) expect(canViewSamplesProfile({ qc_role })).toBe(false)
    // Internal (not a portal role), but the menu gives it no view_samples.
    expect(canViewSamplesProfile({ qc_role: 'logistics_staff', is_global_admin: false })).toBe(false)
    expect(canViewSamplesProfile({ qc_role: null, is_global_admin: true })).toBe(false)
    expect(canViewSamplesProfile({ qc_role: '' })).toBe(false)
    expect(canViewSamplesProfile(null)).toBe(false)
  })

  it('reads the caller\'s own profile', async () => {
    const reads: string[] = []
    const db = (profile: unknown) => ({
      from: (table: string) => ({
        select: (cols: string) => {
          reads.push(`${table}: ${cols}`)
          return { eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }
        },
      }),
    }) as any
    expect(await canViewSamples(db({ qc_role: 'lab_personnel', is_global_admin: false }), 'u1')).toBe(true)
    expect(await canViewSamples(db({ qc_role: 'client', is_global_admin: false }), 'u1')).toBe(false)
    expect(await canViewSamples(db(null), 'u1')).toBe(false)
    expect(reads).toEqual(Array(3).fill('profiles: is_global_admin, qc_role'))
  })
})
