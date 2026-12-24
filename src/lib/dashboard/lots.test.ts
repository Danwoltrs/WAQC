import { describe, expect, it } from 'vitest'
import {
  buildDecidedLots, lotLabel, nextStep, openStage, outcomeOfLots, rejectedWithoutNewSample,
  type DecidedLot, type LotCertificate, type LotMember,
} from './lots'

const member = (id: string, over: Partial<LotMember> = {}): LotMember => ({
  id, labSourceId: null, laboratoryId: 'santos', createdAt: '2026-12-10T12:00:00Z', sampleType: 'pss',
  clientId: 'ahold', clientName: 'Ahold', sellerName: 'Eisa', quality: 'NY 2/3', bags60: 320, label: `SMP ${id}`, wolthersNr: null, ...over,
})
const cert = (sampleId: string, over: Partial<LotCertificate> = {}): LotCertificate => ({
  sampleId, number: `SAK-${sampleId}/26`, createdAt: '2026-12-12T12:00:00Z', isRejected: false, violations: [], ...over,
})

describe('openStage', () => {
  it.each([
    [{ status: 'received', workflow_stage: 'received' }, 'assign'],
    [{ status: 'in_progress', workflow_stage: 'roasting' }, 'assign'],
    [{ status: null, workflow_stage: null }, 'assign'],
    [{ status: 'in_progress', workflow_stage: 'analysis' }, 'cup'],
    [{ status: 'under_review', workflow_stage: 'review' }, 'grade'],
    [{ status: 'approved', workflow_stage: 'review' }, null],
    [{ status: 'approved', workflow_stage: 'certified' }, null],
    [{ status: 'rejected', workflow_stage: 'rejected' }, null],
    [{ status: 'sent_to_clients', workflow_stage: 'certified' }, null],
    [{ status: 'in_progress', workflow_stage: 'certified' }, null],
  ])('%j is %s', (s, stage) => expect(openStage(s)).toBe(stage))
})

it('nextStep says what is left', () => {
  expect(nextStep('cup', { done: 1, assigned: 3 })).toBe('Cupping, 1 of 3 done')
  expect(nextStep('cup', { done: 0, assigned: 0 })).toBe('Cupping')
  expect(nextStep('assign', { done: 0, assigned: 0 })).toBe('Assign cuppers')
  expect(nextStep('grade', { done: 2, assigned: 2 })).toBe('Finish grading')
})

it('lotLabel never shows the internal number', () => {
  expect(lotLabel({ certificate_id: 'c', certificate_number: 'SAK-012047/26' })).toBe('SAK-012047/26')
  expect(lotLabel({ exporter_sample_number: '144/26', wolthers_contract_nr: '43318/26' })).toBe('SMP 144/26')
  expect(lotLabel({ wolthers_contract_nr: '43318/26' })).toBe('43318/26')
  expect(lotLabel({ buyer_contract_nr: 'IR0007621-1' })).toBe('IR0007621-1')
  expect(lotLabel({})).toBe('No reference')
  expect(lotLabel({ certificate_id: 'c', certificate_number: 'SAN-00940/26' })).toBe('No reference')
})

describe('buildDecidedLots', () => {
  it('one lot with three contracts and three certificates is one decided lot, bags added up', () => {
    const lots = buildDecidedLots(
      [member('a', { wolthersNr: '1/26' }), member('b', { labSourceId: 'a', wolthersNr: '2/26' }), member('c', { labSourceId: 'a', bags60: null, wolthersNr: '3/26' })],
      [cert('a'), cert('b'), cert('c')],
    )
    expect(lots).toHaveLength(1)
    expect(lots[0]).toMatchObject({ lotId: 'a', certificateSampleId: 'a', bags: 640, contracts: ['1/26', '2/26', '3/26'], label: 'SAK-a/26', receivedAt: '2026-12-10T12:00:00Z', rejected: false, reason: null })
  })

  it('a certificate for a contract added later does not move decidedAt', () => {
    const [lot] = buildDecidedLots(
      [member('a'), member('b', { labSourceId: 'a' })],
      [cert('b', { createdAt: '2026-12-21T12:00:00Z' }), cert('a', { createdAt: '2026-10-02T12:00:00Z' })],
    )
    expect(lot.decidedAt).toBe('2026-10-02T12:00:00Z')
  })

  it("the lab unit's verdict wins over a sibling's", () => {
    const [lot] = buildDecidedLots(
      [member('a'), member('b', { labSourceId: 'a' })],
      [cert('b', { createdAt: '2026-12-11T12:00:00Z' }), cert('a', { isRejected: true, violations: ['Moisture: 13 exceeds maximum (12)', 'Quakers: 12 exceeds maximum (8)'] })],
    )
    expect(lot).toMatchObject({ rejected: true, reason: 'quakers', reasons: ['quakers', 'moisture'] })
  })

  it('a contract row whose lab unit is gone still makes one lot', () => {
    const lots = buildDecidedLots([member('b', { labSourceId: 'gone' }), member('c', { labSourceId: 'gone' })], [cert('b'), cert('c')])
    expect(lots.map((l) => l.lotId)).toEqual(['gone'])
  })

  it('a type sample is not a decided lot', () => {
    expect(buildDecidedLots([member('t', { sampleType: 'type' })], [cert('t', { isRejected: true })])).toEqual([])
  })

  it('a lot with no certificate is not decided, and a legacy SAN certificate keeps the lot label', () => {
    expect(buildDecidedLots([member('a')], [])).toEqual([])
    expect(buildDecidedLots([member('a')], [cert('a', { number: 'SAN-00940/26' })])[0].label).toBe('SMP a')
  })
})

describe('outcomeOfLots', () => {
  const lot = (days: number, rejected = false) =>
    ({ receivedAt: '2026-12-01T00:00:00Z', decidedAt: new Date(Date.UTC(2026, 11, 1) + days * 864e5).toISOString(), rejected }) as DecidedLot
  it('no lots gives no rate and no days, not 0', () => {
    expect(outcomeOfLots([])).toEqual({ decided: 0, approved: 0, rejected: 0, approvalRate: null, medianDays: null })
  })
  it('uses the middle value, so one stuck lot does not distort it', () => {
    expect(outcomeOfLots([lot(1), lot(2), lot(60, true)])).toEqual({ decided: 3, approved: 2, rejected: 1, approvalRate: 67, medianDays: 2 })
    expect(outcomeOfLots([lot(1), lot(2.5)]).medianDays).toBe(1.8)
  })
})

describe('rejectedWithoutNewSample', () => {
  const rejected = (over: Partial<DecidedLot> = {}) =>
    ({ lotId: 'r', sampleType: 'pss', receivedAt: '2026-12-01T12:00:00Z', rejected: true, contracts: ['1/26', '2/26'], ...over }) as DecidedLot
  const pss = (wolthersNr: string, createdAt = '2026-12-05T12:00:00Z', lotId = 'n') => ({ lotId, createdAt, wolthersNr })

  it('leaves the list only when every contract has a later PSS', () => {
    expect(rejectedWithoutNewSample([rejected()], [])).toHaveLength(1)
    expect(rejectedWithoutNewSample([rejected()], [pss('1/26')])).toHaveLength(1)
    expect(rejectedWithoutNewSample([rejected()], [pss('1/26'), pss(' 2/26 ')])).toHaveLength(0)
  })
  it('an earlier PSS, or the rejected lot itself, is no new sample', () => {
    expect(rejectedWithoutNewSample([rejected()], [pss('1/26', '2026-11-01T12:00:00Z'), pss('2/26', '2026-12-02T12:00:00Z', 'r')])).toHaveLength(1)
  })
  it('ignores approved lots, other sample types and lots with no Wolthers contract', () => {
    expect(rejectedWithoutNewSample([rejected({ rejected: false }), rejected({ sampleType: 'ss' }), rejected({ contracts: [] })], [])).toEqual([])
  })
})
