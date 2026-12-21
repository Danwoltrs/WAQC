import { afterEach, describe, expect, it } from 'vitest'
import { draftFromVisit, hostRole, isTripVisit, loadTripDraft, loadTripLink, type RegisterCompany, type TripVisitRow } from './trip-link'

const visit: TripVisitRow = { id: 'i1', trip_id: 't1', kind: 'visit', day: '2027-01-12', title: 'Visit Cooxupé', town: 'Guaxupé', place_name: 'Cooxupé HQ', company_id: 'h' }
const host: RegisterCompany = { id: 'h', name: 'Cooperativa Regional de Cafeicultores em Guaxupé Ltda', fantasy_name: 'Cooxupé', trading_roles: ['seller'] }
const blaser: RegisterCompany = { id: 'b', name: 'Blaser Trading AG', fantasy_name: 'Blaser', trading_roles: ['buyer'] }

/** A tiny stand-in for the Supabase client: eq/in filters over in-memory tables. */
function fakeDb(tables: Record<string, any[]>): any {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])]
      const q: any = {
        select: () => q,
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), q),
        in: (c: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => unknown) => res({ data: rows, error: null }),
      }
      return q
    },
  }
}

describe('hostRole', () => {
  const c = (r: string[] | null): RegisterCompany => ({ id: 'x', name: 'X', fantasy_name: null, trading_roles: r })
  it('maps trading roles to a calibration role', () => {
    expect(hostRole(c(['seller']))).toBe('exporter')
    expect(hostRole(c(['importer', 'buyer']))).toBe('importer')
    expect(hostRole(c(['buyer']))).toBe('other')
    expect(hostRole(c(null))).toBe('other')
    expect(hostRole(c(['producer']))).toBe('producer')
    expect(hostRole(c(['exporter']))).toBe('exporter')
  })
})

describe('draftFromVisit', () => {
  it('puts the host first, once, with fantasy names', () => {
    expect(draftFromVisit(visit, host, [blaser, host])).toEqual({
      title: 'Cooxupé',
      session_date: '2027-01-12',
      location: 'Guaxupé',
      companies: [{ company_id: 'h', name: 'Cooxupé', role: 'exporter' }, { company_id: 'b', name: 'Blaser', role: 'buyer' }],
      trip_id: 't1',
      trip_plan_item_id: 'i1',
    })
  })
  it('falls back to the visit title without a host', () => {
    const d = draftFromVisit(visit, null, [blaser])
    expect(d.title).toBe('Visit Cooxupé')
    expect(d.companies).toEqual([{ company_id: 'b', name: 'Blaser', role: 'buyer' }])
  })
  it('picks the location from town, then place, then nothing', () => {
    expect(draftFromVisit({ ...visit, town: null }, host, []).location).toBe('Cooxupé HQ')
    expect(draftFromVisit({ ...visit, town: null, place_name: null }, host, []).location).toBe('')
  })
  it('uses the name when there is no fantasy name', () => {
    expect(draftFromVisit(visit, { ...host, fantasy_name: null }, []).companies[0].name).toBe(host.name)
  })
})

const tables = () => ({
  trip_plan_items: [visit, { ...visit, id: 'i2', kind: 'drive' }],
  trips: [{ id: 't1', access_code: 'ABC123', title: 'Brazil January' }],
  companies: [host, blaser],
  trip_clients: [{ trip_id: 't1', company_id: 'b' }],
})

describe('loadTripDraft / isTripVisit / loadTripLink', () => {
  afterEach(() => { delete process.env.TRIPS_SITE_URL })
  it('loads a visit with its host and the trip clients', async () => {
    const d = await loadTripDraft(fakeDb(tables()), 'i1')
    expect(d?.title).toBe('Cooxupé')
    expect(d?.companies.map((c) => c.company_id)).toEqual(['h', 'b'])
  })
  it('returns null for a missing or non-visit item', async () => {
    expect(await loadTripDraft(fakeDb(tables()), 'i2')).toBeNull()
    expect(await loadTripDraft(fakeDb(tables()), 'nope')).toBeNull()
  })
  it('checks that an item is a visit on that trip', async () => {
    expect(await isTripVisit(fakeDb(tables()), 't1', 'i1')).toBe(true)
    expect(await isTripVisit(fakeDb(tables()), 't1', 'i2')).toBe(false)
    expect(await isTripVisit(fakeDb(tables()), 't2', 'i1')).toBe(false)
  })
  it('builds the trip link', async () => {
    expect(await loadTripLink(fakeDb(tables()), { trip_id: 't1', trip_plan_item_id: 'i1' })).toEqual({ trip_title: 'Brazil January', visit_title: 'Visit Cooxupé', url: 'https://trips.wolthers.com/trips/ABC123' })
    expect(await loadTripLink(fakeDb(tables()), { trip_id: 't1', trip_plan_item_id: null })).toBeNull()
    process.env.TRIPS_SITE_URL = 'https://t.example/'
    expect((await loadTripLink(fakeDb(tables()), { trip_id: 't1', trip_plan_item_id: 'i1' }))?.url).toBe('https://t.example/trips/ABC123')
  })
})
