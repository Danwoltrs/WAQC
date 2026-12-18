import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/supabase-server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase-service', () => ({ serviceRoleClient: vi.fn() }))

import { addSeatDevice, consolidateSeat, guestFromRequest, seatByName, seatOfUser, type Db } from './server'
import { hashToken } from './tokens'

/**
 * Just enough of the Supabase query builder, in memory, to run the seat
 * rules end to end. `userColumn: false` is the database before the
 * calibration_seat_devices migration.
 */
type Row = Record<string, any>
function fakeDb(tables: Record<string, Row[]>, { userColumn = true } = {}) {
  const missing = (s: string) => !userColumn && /user_id/.test(s)
  class Q {
    private filters: ((r: Row) => boolean)[] = []
    private op: 'select' | 'update' | 'insert' | 'upsert' | 'delete' = 'select'
    private payload: Row = {}
    private one: 'single' | 'maybe' | null = null
    private head = false
    private bad = false
    constructor(private table: string) {}
    select(cols = '*', opts?: { head?: boolean }) {
      if (missing(cols)) this.bad = true
      this.head = !!opts?.head
      return this
    }
    eq(c: string, v: unknown) { if (missing(c)) this.bad = true; this.filters.push((r) => r[c] === v); return this }
    is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this }
    in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this }
    or(expr: string) {
      if (missing(expr)) this.bad = true
      const parts = expr.split(',').map((p) => p.split('.eq.'))
      this.filters.push((r) => parts.some(([c, v]) => String(r[c]) === v))
      return this
    }
    order() { return this }
    update(p: Row) { this.op = 'update'; this.payload = p; if (Object.keys(p).some(missing)) this.bad = true; return this }
    insert(p: Row) { this.op = 'insert'; this.payload = p; if (Object.keys(p).some(missing)) this.bad = true; return this }
    upsert(p: Row) { this.op = 'upsert'; this.payload = p; return this }
    delete() { this.op = 'delete'; return this }
    single() { this.one = 'single'; return this }
    maybeSingle() { this.one = 'maybe'; return this }
    private run() {
      if (this.bad) return { data: null, error: { message: 'column calibration_participants.user_id does not exist' }, count: null }
      const rows = (tables[this.table] ??= [])
      const hit = rows.filter((r) => this.filters.every((f) => f(r)))
      let out: Row[] = hit
      if (this.op === 'update') hit.forEach((r) => Object.assign(r, this.payload))
      if (this.op === 'delete') tables[this.table] = rows.filter((r) => !hit.includes(r))
      if (this.op === 'insert') { const r = { id: `new-${rows.length}`, joined_at: '2026-12-18T12:00:00Z', ...this.payload }; rows.push(r); out = [r] }
      if (this.op === 'upsert') {
        const key = this.table === 'calibration_participant_tokens' ? 'token_hash' : 'id'
        const found = rows.find((r) => r[key] === this.payload[key])
        if (found) Object.assign(found, this.payload)
        else rows.push({ ...this.payload })
      }
      if (this.head) return { data: null, error: null, count: hit.length }
      if (this.one) return { data: out[0] ?? null, error: this.one === 'single' && !out[0] ? { message: 'no rows' } : null, count: null }
      return { data: out, error: null, count: null }
    }
    then<T>(ok: (v: ReturnType<Q['run']>) => T, ko?: (e: unknown) => T) {
      return Promise.resolve(this.run()).then(ok, ko)
    }
  }
  return { from: (t: string) => new Q(t) } as unknown as Db
}

/** A device token as long as a real one (bearerToken wants 20 characters or more). */
const tok = (id: string) => `device-token-of-seat-${id}`
const seat = (id: string, joined: string, extra: Row = {}): Row => ({
  id, session_id: 'sess', display_name: 'Daniel Wolthers', company_name: 'Wolthers & Associates', session_company_id: null,
  is_host: true, locale: 'en', preference_order: [], preference_note: null, joined_at: joined, last_seen_at: joined,
  account_id: null, profile_id: null, user_id: null, removed_at: null, token_hash: hashToken(tok(id)), ...extra,
})
const score = (id: string, participant: string, sample: string, updated: string): Row => ({ id, session_id: 'sess', participant_id: participant, sample_id: sample, updated_at: updated })
const bearer = (token: string) => new NextRequest('http://localhost/api', { headers: { authorization: `Bearer ${token}` } })

describe('one seat per person, on any device', () => {
  const U = '11111111-2222-3333-4444-555555555555'

  it('folds the seats one login took on three devices into the one with the scores', async () => {
    const tables = {
      calibration_participants: [
        seat('a', '2026-12-18T10:00:00Z', { profile_id: U, user_id: U }),
        seat('b', '2026-12-18T10:20:00Z', { profile_id: U, user_id: U }),
        seat('c', '2026-12-18T10:40:00Z', { profile_id: U, user_id: U, account_id: 'acc', preference_order: ['s1'] }),
      ],
      calibration_scores: [
        score('a1', 'a', 's1', '2026-12-18T10:05:00Z'),
        score('a2', 'a', 's2', '2026-12-18T10:06:00Z'),
        score('c3', 'c', 's3', '2026-12-18T10:45:00Z'),
      ],
      calibration_participant_tokens: [] as Row[],
    }
    const d = fakeDb(tables)
    // The phone holds seat c's token: it gets seat a, with every score.
    expect(await consolidateSeat(d, 'sess', 'c')).toBe('a')
    expect(tables.calibration_scores.map((r) => r.participant_id)).toEqual(['a', 'a', 'a'])
    const byId = Object.fromEntries(tables.calibration_participants.map((r) => [r.id, r]))
    expect(byId.b.removed_at).not.toBeNull()
    expect(byId.c.removed_at).not.toBeNull()
    expect(byId.a).toMatchObject({ removed_at: null, account_id: 'acc', preference_order: ['s1'] })
    // Every device follows: seat c's phone now opens seat a.
    const me = await guestFromRequest(d, bearer(tok('c')), 'sess')
    expect(me?.id).toBe('a')
    expect((await guestFromRequest(d, bearer(tok('b')), 'sess'))?.id).toBe('a')
    // Nothing left to fold.
    expect(await consolidateSeat(d, 'sess', 'a')).toBe('a')
  })

  it('finds a signed-in user again, with or without the user column', async () => {
    for (const userColumn of [true, false]) {
      const d = fakeDb({ calibration_participants: [seat('a', '2026-12-18T10:00:00Z', { profile_id: U, user_id: userColumn ? U : undefined })] }, { userColumn })
      expect((await seatOfUser(d, 'sess', U))?.id).toBe('a')
      expect(await seatOfUser(d, 'sess', 'not-a-uuid')).toBeNull()
    }
  })

  it('leaves the seats as they are when a device cannot be added', async () => {
    const tables = {
      calibration_participants: [seat('a', '2026-12-18T10:00:00Z', { profile_id: U }), seat('b', '2026-12-18T10:20:00Z', { profile_id: U })],
      calibration_scores: [score('a1', 'a', 's1', '2026-12-18T10:05:00Z')],
    }
    const d = fakeDb(tables, { userColumn: false })
    // The fake has no tokens table problem; break it the way a missing table would.
    const from = d.from.bind(d)
    ;(d as any).from = (t: string) => (t === 'calibration_participant_tokens' ? { update: () => ({ eq: async () => ({ error: { message: 'relation does not exist' } }) }) } : from(t))
    expect(await consolidateSeat(d, 'sess', 'b')).toBe('b')
    expect(tables.calibration_participants.every((r) => r.removed_at === null)).toBe(true)
  })

  it('offers a guest without an account their seat by name and company, never the reference or a signed-in seat', async () => {
    const tables = {
      calibration_participants: [
        seat('host', '2026-12-18T10:00:00Z', { display_name: 'Matheus', company_name: 'Wolthers' }),
        seat('mine', '2026-12-18T10:01:00Z', { display_name: 'Lucas Prado', company_name: 'Cerradi', is_host: false, session_company_id: 'co' }),
        seat('portal', '2026-12-18T10:02:00Z', { display_name: 'Ana Lima', company_name: 'Rich', is_host: false, user_id: U }),
      ],
      calibration_scores: [score('m1', 'mine', 's1', '2026-12-18T10:05:00Z')],
      calibration_participant_tokens: [] as Row[],
    }
    const d = fakeDb(tables)
    expect(await seatByName(d, 'sess', 'lucas  prado', { id: 'co', name: 'Cerradi' })).toMatchObject({ seat: { id: 'mine' }, scored: 1 })
    expect(await seatByName(d, 'sess', 'Lúcas Prado', { id: null, name: 'cerradi' })).toMatchObject({ seat: { id: 'mine' } })
    expect(await seatByName(d, 'sess', 'Lucas Prado', { id: null, name: 'Other Co' })).toBeNull()
    expect(await seatByName(d, 'sess', 'Matheus', { id: null, name: 'Wolthers' })).toBeNull()
    expect(await seatByName(d, 'sess', 'Ana Lima', { id: null, name: 'Rich' })).toBeNull()
    // Taken on a second phone, both phones open the same seat.
    expect(await addSeatDevice(d, 'mine', 'second-phone-token-000000')).toBe(true)
    expect((await guestFromRequest(d, bearer('second-phone-token-000000'), 'sess'))?.id).toBe('mine')
    expect((await guestFromRequest(d, bearer(tok('mine')), 'sess'))?.id).toBe('mine')
  })
})
