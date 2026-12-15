// src/lib/portal/company-handle.ts
import type { SupabaseClient } from '@supabase/supabase-js'
import { companyDisplayName } from '@/lib/contract-intake-mapping'

/**
 * The portal's address names the company by its fantasy name
 * (`/portal?company=swiss-water`), not by its id. The name is only what the
 * address shows: every portal request still carries the company id, and the
 * access gate checks that id as before.
 */

/** 'Swiss Water Café & Co.' -> 'swiss-water-cafe-co'. Empty when nothing is left. */
export function companyHandle(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** A string that could be a handle: lower-case letters, digits and single dashes. */
export function isCompanyHandle(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 120
}

/**
 * A case-insensitive regex (PostgREST imatch) for every name whose handle
 * could be `handle`: a dash is any run of spaces or punctuation, a letter that
 * may carry an accent is any one character. Rows are then checked exactly.
 */
export function handleSearchPattern(handle: string): string {
  const SEP = '[^a-z0-9]'
  const body = handle
    .split('-')
    .map((part) => part.replace(/[aeiouycn]/g, '.'))
    .join(`${SEP}+`)
  return `^${SEP}*${body}${SEP}*$`
}

/**
 * Gives each company its handle, or its id when the handle is empty or another
 * company in the same list goes by it.
 */
export function assignHandles<T extends { id: string; name: string }>(companies: T[]): (T & { handle: string })[] {
  const count = new Map<string, number>()
  for (const c of companies) {
    const h = companyHandle(c.name)
    count.set(h, (count.get(h) ?? 0) + 1)
  }
  return companies.map((c) => {
    const h = companyHandle(c.name)
    return { ...c, handle: h && count.get(h) === 1 ? h : c.id }
  })
}

const NAME_COLUMNS = 'id, name, fantasy_name, is_qc_client'

/**
 * The ids of the companies whose display name has this handle. The register
 * holds the same name twice for some companies; when exactly one of them is a
 * QC client, the handle is that one's.
 */
export async function companiesByHandle(admin: SupabaseClient<any>, handle: string): Promise<string[]> {
  const pattern = handleSearchPattern(handle)
  const { data, error } = await admin
    .from('companies')
    .select(NAME_COLUMNS)
    .or(`fantasy_name.imatch."${pattern}",name.imatch."${pattern}"`)
    .limit(200)
  if (error) throw error
  const matches = (data ?? []).filter((row: any) => companyHandle(companyDisplayName(row)) === handle)
  const qcClients = matches.filter((row: any) => row.is_qc_client)
  return (qcClients.length === 1 ? qcClients : matches).map((row: any) => String(row.id).toLowerCase())
}

/**
 * The handle for one company: its name when companiesByHandle gives the name to
 * it alone, else its id. A failed lookup also gives the id, which always works.
 */
export async function uniqueHandleFor(admin: SupabaseClient<any>, companyId: string, name: string): Promise<string> {
  const handle = companyHandle(name)
  if (!handle) return companyId
  try {
    const ids = await companiesByHandle(admin, handle)
    return ids.length === 1 && ids[0] === companyId.toLowerCase() ? handle : companyId
  } catch (err) {
    console.error('portal handle: lookup failed', (err as { message?: string })?.message ?? err)
    return companyId
  }
}
