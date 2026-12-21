import type { Db } from './server'
import type { CalibrationSession, CompanyRole } from './types'

/**
 * The link between a calibration session and a visit on a trip (the trips app
 * shares this database): a draft to start a session from a visit, a check that
 * a visit is real, and the trip's address for the session screen.
 */

export interface TripVisitRow {
  id: string
  trip_id: string
  kind: string
  day: string
  title: string
  town: string | null
  place_name: string | null
  company_id: string | null
}

export interface RegisterCompany {
  id: string
  name: string
  fantasy_name: string | null
  trading_roles: string[] | null
}

export interface TripDraft {
  title: string
  session_date: string
  location: string
  companies: { company_id: string; name: string; role: CompanyRole }[]
  trip_id: string
  trip_plan_item_id: string
}

export interface TripLink {
  trip_title: string
  visit_title: string
  url: string
}

const VISIT_COLUMNS = 'id, trip_id, kind, day, title, town, place_name, company_id'
const COMPANY_COLUMNS = 'id, name, fantasy_name, trading_roles'

const shownName = (c: RegisterCompany) => c.fantasy_name || c.name

/** The role a host plays at its own table. */
export function hostRole(c: RegisterCompany): CompanyRole {
  const roles = c.trading_roles ?? []
  if (roles.includes('importer')) return 'importer'
  if (roles.includes('exporter') || roles.includes('seller')) return 'exporter'
  if (roles.includes('producer')) return 'producer'
  return 'other'
}

function clientRole(c: RegisterCompany): CompanyRole {
  const roles = c.trading_roles ?? []
  if (roles.includes('buyer') && !roles.includes('importer')) return 'buyer'
  if (roles.includes('roaster')) return 'roaster'
  return hostRole(c)
}

export function draftFromVisit(visit: TripVisitRow, host: RegisterCompany | null, clients: RegisterCompany[]): TripDraft {
  const companies: TripDraft['companies'] = []
  if (host) companies.push({ company_id: host.id, name: shownName(host), role: hostRole(host) })
  for (const c of clients) {
    if (companies.some((x) => x.company_id === c.id)) continue
    companies.push({ company_id: c.id, name: shownName(c), role: clientRole(c) })
  }
  return {
    title: host ? shownName(host) : visit.title,
    session_date: visit.day,
    location: visit.town || visit.place_name || '',
    companies,
    trip_id: visit.trip_id,
    trip_plan_item_id: visit.id,
  }
}

export async function loadTripDraft(d: Db, itemId: string): Promise<TripDraft | null> {
  const { data: visit, error } = await d.from('trip_plan_items').select(VISIT_COLUMNS).eq('id', itemId).maybeSingle()
  if (error) throw new Error(`trip visit read failed: ${error.message}`)
  if (!visit || visit.kind !== 'visit') return null
  const { data: links, error: linkError } = await d.from('trip_clients').select('company_id').eq('trip_id', visit.trip_id)
  if (linkError) throw new Error(`trip clients read failed: ${linkError.message}`)
  const ids = [...new Set([...(links ?? []).map((l: any) => l.company_id as string), ...(visit.company_id ? [visit.company_id as string] : [])])]
  let companies: RegisterCompany[] = []
  if (ids.length) {
    const { data, error: companyError } = await d.from('companies').select(COMPANY_COLUMNS).in('id', ids)
    if (companyError) throw new Error(`companies read failed: ${companyError.message}`)
    companies = (data ?? []) as RegisterCompany[]
  }
  const host = visit.company_id ? companies.find((c) => c.id === visit.company_id) ?? null : null
  const clientIds = new Set((links ?? []).map((l: any) => l.company_id))
  return draftFromVisit(visit as TripVisitRow, host, companies.filter((c) => clientIds.has(c.id)))
}

/** True when the item is a visit on that trip. */
export async function isTripVisit(d: Db, tripId: string, itemId: string): Promise<boolean> {
  const { data, error } = await d.from('trip_plan_items').select('id').eq('id', itemId).eq('trip_id', tripId).eq('kind', 'visit').maybeSingle()
  if (error) throw new Error(`trip visit read failed: ${error.message}`)
  return !!data
}

export function tripsSiteUrl(): string {
  return (process.env.TRIPS_SITE_URL || 'https://trips.wolthers.com').replace(/\/+$/, '')
}

export async function loadTripLink(d: Db, s: Pick<CalibrationSession, 'trip_id' | 'trip_plan_item_id'>): Promise<TripLink | null> {
  if (!s.trip_id || !s.trip_plan_item_id) return null
  const { data: item, error } = await d.from('trip_plan_items').select('title').eq('id', s.trip_plan_item_id).maybeSingle()
  if (error) throw new Error(`trip visit read failed: ${error.message}`)
  if (!item) return null
  const { data: trip, error: tripError } = await d.from('trips').select('title, access_code').eq('id', s.trip_id).maybeSingle()
  if (tripError) throw new Error(`trip read failed: ${tripError.message}`)
  if (!trip?.access_code) return null
  return { trip_title: trip.title, visit_title: item.title, url: `${tripsSiteUrl()}/trips/${trip.access_code}` }
}
