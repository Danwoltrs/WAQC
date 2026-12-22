import { describe, expect, it } from 'vitest'
import { fakeDb } from './test-db'
import { loadDecidedLots } from './load-lots'

const sample = (id: string, over: Record<string, unknown> = {}) => ({
  id, lab_source_sample_id: null, laboratory_id: 'santos', deleted_at: null, sample_type: 'pss', status: 'approved', workflow_stage: 'certified',
  created_at: '2026-12-10T12:00:00Z', tracking_number: 'SAN-00001/26', exporter_sample_number: id, equivalent_60kg_bags: '320.00',
  client_id: 'ahold', client: { name: 'AHOLD DELHAIZE COFFEE COMPANY BV', fantasy_name: 'Ahold' }, seller: null,
  exporter: { name: 'EISA LTDA', fantasy_name: 'Eisa' }, quality_name: null, quality_spec: { custom_name: 'NY 2/3' }, ...over,
})
const db = (samples: any[], certs: Array<Record<string, unknown>>, failing: string[] = []) =>
  fakeDb({
    samples,
    certificates: certs.map((c, i) => ({
      id: `cert-${String(i).padStart(5, '0')}`, status: 'issued', voided_at: null, standby_at: null, is_rejected: false, compliance_violations: null, override_comment: null,
      certificate_number: `SAK-${i}/26`, created_at: '2026-12-15T12:00:00Z', ...c, sample: samples.find((s) => s.id === c.sample_id) ?? null,
    })),
  }, { failing })
const range = { labId: 'santos', start: '2026-12-14T03:00:00Z', end: '2026-12-21T15:00:00Z' }

describe('loadDecidedLots', () => {
  it('names companies by fantasy name and falls back to the shipper and the spec name', async () => {
    const [lot] = await loadDecidedLots(db([sample('a')], [{ sample_id: 'a' }]), range)
    expect(lot).toMatchObject({ lotId: 'a', clientName: 'Ahold', sellerName: 'Eisa', quality: 'NY 2/3', bags: 320, label: 'SAK-0/26' })
  })

  it('a lot decided earlier is not decided again by a contract added now', async () => {
    const samples = [sample('a'), sample('b', { lab_source_sample_id: 'a' })]
    expect(await loadDecidedLots(db(samples, [{ sample_id: 'a', created_at: '2026-10-02T12:00:00Z' }, { sample_id: 'b' }]), range)).toEqual([])
  })

  it('only the asked laboratory; every one when labId is null', async () => {
    const d = db([sample('a'), sample('c', { laboratory_id: 'bun' })], [{ sample_id: 'a' }, { sample_id: 'c' }])
    expect((await loadDecidedLots(d, range)).map((l) => l.lotId)).toEqual(['a'])
    expect((await loadDecidedLots(d, { ...range, labId: null })).map((l) => l.lotId).sort()).toEqual(['a', 'c'])
  })

  it('leaves out voided, revoked and plain draft certificates and deleted samples', async () => {
    const samples = ['v', 'r', 'dr', 'del'].map((id) => sample(id, id === 'del' ? { deleted_at: 'x' } : {}))
    expect(await loadDecidedLots(db(samples, [
      { sample_id: 'v', voided_at: 'x' }, { sample_id: 'r', status: 'revoked' }, { sample_id: 'dr', status: 'draft' }, { sample_id: 'del' },
    ]), range)).toEqual([])
  })

  it('a pre-certificate on standby has decided its lot', async () => {
    const lots = await loadDecidedLots(db([sample('s')], [{ sample_id: 's', status: 'draft', standby_at: '2026-12-15T12:00:00Z' }]), range)
    expect(lots.map((l) => l.lotId)).toEqual(['s'])
  })

  it('reads past the 1,000 rows one answer holds', async () => {
    const ids = Array.from({ length: 1200 }, (_, i) => `lot-${i}`)
    expect(await loadDecidedLots(db(ids.map((id) => sample(id)), ids.map((sample_id) => ({ sample_id }))), range)).toHaveLength(1200)
  })

  it.each(['certificates', 'samples'])('throws when %s cannot be read', async (table) => {
    await expect(loadDecidedLots(db([sample('a')], [{ sample_id: 'a' }], [table]), range)).rejects.toThrow()
  })
})
