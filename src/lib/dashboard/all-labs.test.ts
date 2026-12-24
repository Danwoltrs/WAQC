import { describe, expect, it } from 'vitest'
import { loadAllLabs } from './all-labs'
import { fakeDb } from './test-db'

const now = new Date('2026-12-21T15:00:00Z')
const laboratories = [
  { id: 'santos', name: 'W', city: 'Santos', country: 'Brazil', is_active: true },
  { id: 'bun', name: 'W', city: 'Buenaventura', country: 'Colombia', is_active: true },
  { id: 'peru', name: 'W', city: 'Peru', country: 'Peru', is_active: true },
  { id: 'closed', name: 'Old lab', city: 'Varginha', country: 'Brazil', is_active: false },
  { id: 'shut', name: 'Shut lab', city: 'Vitoria', country: 'Brazil', is_active: false },
]
const CLIENTS: Record<string, { name: string; fantasy_name: string }> = {
  ahold: { name: 'AHOLD DELHAIZE BV', fantasy_name: 'Ahold' }, blaser: { name: 'BLASER AG', fantasy_name: 'Blaser' },
}
const QUAKERS = ['Quakers: 12 exceeds maximum (8)']
const MOISTURE = ['Moisture: 13 exceeds maximum (12)']

interface Lot { seller?: string; id: string; lab?: string; client?: string | null; rejected?: string[]; at?: string; type?: string; of?: string; open?: boolean; received?: string }
function db(lots: Lot[]) {
  const samples = lots.map((l) => ({
    id: l.id, tracking_number: `SAN-${l.id}/26`, lab_source_sample_id: l.of ?? null, laboratory_id: l.lab ?? 'santos', deleted_at: null, sample_type: l.type ?? 'pss',
    status: l.open ? 'in_progress' : l.rejected ? 'rejected' : 'approved', workflow_stage: l.open ? 'analysis' : 'certified',
    created_at: l.received ?? '2026-12-08T12:00:00Z', exporter_sample_number: l.id, equivalent_60kg_bags: 100,
    client_id: l.client === undefined ? 'ahold' : l.client, client: l.client === null ? null : CLIENTS[l.client ?? 'ahold'], seller: l.seller ? { name: `${l.seller} LTDA`, fantasy_name: l.seller } : null, exporter: null, quality_name: null, quality_spec: null,
  }))
  const certificates = lots.filter((l) => !l.open).map((l) => ({
    id: `c-${l.id}`, sample_id: l.id, certificate_number: `SAN-${l.id}/26`, status: 'issued', voided_at: null, standby_at: null, override_comment: null,
    is_rejected: !!l.rejected, compliance_violations: l.rejected ?? null, created_at: l.at ?? '2026-12-10T12:00:00Z', sample: samples.find((s) => s.id === l.id),
  }))
  return fakeDb({ laboratories, samples, certificates })
}

const mixed: Lot[] = [
  { id: 'a1' }, { id: 'a2', of: 'a1' }, { id: 'a3', rejected: QUAKERS }, { id: 'a4', rejected: MOISTURE }, { id: 'a5', rejected: MOISTURE },
  { id: 'b1', client: 'blaser', lab: 'bun' }, { id: 'n1', client: null, lab: 'closed' }, { id: 't1', type: 'type' },
  { id: 'o1', open: true }, { id: 'o2', open: true, lab: 'bun' },
  { id: 'p1', at: '2026-08-10T12:00:00Z', received: '2026-08-08T12:00:00Z' },
]

describe('loadAllLabs', () => {
  it('labs, clients and weeks each add up to the lots decided, and reasons to those rejected', async () => {
    const d = await loadAllLabs(db(mixed), '12w', now)
    const { decided, rejected } = d.outcome.now
    expect([decided, rejected]).toEqual([6, 3])
    expect(d.labs.reduce((n, l) => n + l.decided, 0)).toBe(decided)
    expect(d.clients.reduce((n, c) => n + c.lots, 0)).toBe(decided)
    expect(d.weeks.reduce((n, w) => n + w.approved + w.rejected, 0)).toBe(decided)
    expect(d.reasons).toEqual([{ label: 'Moisture', count: 2 }, { label: 'Quakers', count: 1 }])
    expect(d.outcome.before.decided).toBe(1)
  })

  it('lists every active laboratory, and a closed one only when it has lots', async () => {
    const { labs } = await loadAllLabs(db(mixed), '12w', now)
    expect(labs.map((l) => [l.city, l.open, l.decided, l.approvalRate])).toEqual([
      ['Santos', 1, 4, 25], ['Buenaventura', 1, 1, 100], ['Varginha', 0, 1, 100], ['Peru', 0, 0, null],
    ])
  })

  it('clients: lowest approval first, bags over every contract, the main reason named', async () => {
    const { clients } = await loadAllLabs(db(mixed), '12w', now)
    expect(clients).toEqual([
      expect.objectContaining({ id: 'ahold', name: 'Ahold', lots: 4, bags: 500, approvalRate: 25, mainReason: 'Moisture' }),
      expect.objectContaining({ id: 'blaser', name: 'Blaser', lots: 1, bags: 100, approvalRate: 100, mainReason: null }),
      expect.objectContaining({ id: null, name: 'No client', lots: 1, bags: 100, approvalRate: 100, mainReason: null }),
    ])
  })

  it("a client's suppliers, lowest approval first, add up to its lots and bags", async () => {
    const { clients } = await loadAllLabs(db([
      { id: 'e1', seller: 'Eisa' }, { id: 'e2', seller: 'Eisa', rejected: QUAKERS }, { id: 'e3', of: 'e1' },
      { id: 'm1', seller: 'Minasul' }, { id: 'n1' }, { id: 'x1', client: 'blaser', seller: 'Eisa' },
    ]), '12w', now)
    const ahold = clients.find((c) => c.id === 'ahold')!
    expect(ahold.suppliers).toEqual([
      { name: 'Eisa', lots: 2, bags: 300, rejected: 1, approvalRate: 50, mainReason: 'Quakers' },
      { name: 'Minasul', lots: 1, bags: 100, rejected: 0, approvalRate: 100, mainReason: null },
      { name: 'No seller', lots: 1, bags: 100, rejected: 0, approvalRate: 100, mainReason: null },
    ])
    expect(ahold.suppliers.reduce((n, s) => n + s.lots, 0)).toBe(ahold.lots)
    expect(ahold.suppliers.reduce((n, s) => n + s.bags, 0)).toBe(ahold.bags)
  })

  it("lists a client's rejected lots, newest first, with every reason, and compares with the period before", async () => {
    const { clients } = await loadAllLabs(db([
      { id: 'r1', seller: 'Eisa', rejected: [...MOISTURE, ...QUAKERS], at: '2026-12-08T12:00:00Z' }, { id: 'r2', rejected: MOISTURE, lab: 'bun', at: '2026-12-16T01:00:00Z' }, { id: 'ok' },
      { id: 'p1', at: '2026-08-10T12:00:00Z', received: '2026-08-08T12:00:00Z' }, { id: 'p2', rejected: QUAKERS, at: '2026-08-11T12:00:00Z', received: '2026-08-08T12:00:00Z' },
    ]), '12w', now)
    const [ahold] = clients
    expect(ahold.rejections).toEqual([
      { certificateSampleId: 'r2', label: 'SMP r2', sampleType: 'pss', seller: null, quality: null, lab: 'Buenaventura', day: '2026-12-15', reasons: ['Moisture'] },
      { certificateSampleId: 'r1', label: 'SMP r1', sampleType: 'pss', seller: 'Eisa', quality: null, lab: 'Santos', day: '2026-12-08', reasons: ['Quakers', 'Moisture'] },
    ])
    expect(ahold.reasons).toEqual([{ label: 'Quakers', count: 1 }, { label: 'Moisture', count: 1 }])
    expect(ahold.before).toEqual({ lots: 2, approvalRate: 50 })
  })

  it('a tie between reasons goes to the more severe one', async () => {
    const { clients } = await loadAllLabs(db([{ id: 'x', rejected: MOISTURE }, { id: 'y', rejected: QUAKERS }]), '12w', now)
    expect(clients[0].mainReason).toBe('Quakers')
  })

  it('received counts lab units taken in, type samples included, now and before', async () => {
    expect((await loadAllLabs(db(mixed), '12w', now)).received).toEqual({ now: 9, before: 1 })
  })

  it('counts all of 1,200 certificates and never carries the internal number', async () => {
    const d = await loadAllLabs(db(Array.from({ length: 1200 }, (_, i) => ({ id: `l${i}` }))), 'year', now)
    expect(d.outcome.now.decided).toBe(1200)
    expect(d.received.now).toBe(1200)
    expect(JSON.stringify(d)).not.toContain('SAN-')
  })
})
