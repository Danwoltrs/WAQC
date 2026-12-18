import type { SessionCompany } from './types'

/**
 * The companies a guest can pick at join. Staff list some at setup; a guest
 * who types one that is not there adds it, so the next person from the same
 * company picks it instead of typing it again.
 */

export const COMPANY_NAME_MAX = 120
/** Guests stop adding companies to the list past this many; their seat still keeps the name. */
export const TABLE_COMPANIES_MAX = 60
export const WOLTHERS_COMPANY = 'Wolthers & Associates'

/** One spelling for "Acme  coffee" and "ACME Coffee". */
export function companyKey(name: string): string {
  return name.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim()
}

export function findTableCompany<T extends Pick<SessionCompany, 'name'>>(companies: readonly T[], name: string): T | undefined {
  const key = companyKey(name)
  return companies.find((c) => companyKey(c.name) === key)
}

/** Where a typed company goes in the list: after everything already there. */
export function nextDisplayOrder(companies: readonly Pick<SessionCompany, 'display_order'>[]): number {
  return companies.reduce((max, c) => Math.max(max, c.display_order), -1) + 1
}

/**
 * The companies as the report names them: a company linked to the register
 * by its full registered name ("Rich Coffee Comércio Ltda", not the trade
 * name "RICH" it was picked under), others as typed. Two entries that come
 * to the same name show once.
 */
export function withFullNames<T extends Pick<SessionCompany, 'company_id' | 'name'>>(companies: readonly T[], register: readonly { id: string; name: string | null }[]): T[] {
  const full = new Map(register.map((r) => [r.id, r.name?.replace(/\s+/g, ' ').trim().slice(0, COMPANY_NAME_MAX) || null] as const))
  const seen = new Set<string>()
  const out: T[] = []
  for (const c of companies) {
    const name = (c.company_id && full.get(c.company_id)) || c.name
    if (seen.has(companyKey(name))) continue
    seen.add(companyKey(name))
    out.push({ ...c, name })
  }
  return out
}
