import { describe, expect, it } from 'vitest'
import { fakeDb } from '@/lib/dashboard/test-db'
import { tinLabelsPendingToday } from './tin-labels-pending'

const now = new Date('2026-12-21T15:00:00Z')
const sample = (id: string, over = {}) => ({
  id, lab_source_sample_id: null, laboratory_id: 'santos', workflow_stage: 'certified', tin_label_printed_at: null, deleted_at: null, ...over,
})
const cert = (sample_id: string, created_at = '2026-12-21T12:00:00Z') => ({ sample_id, certificate_number: `X-${sample_id}`, created_at })

describe('tinLabelsPendingToday', () => {
  it('is one tin per lot, however many contracts were certified today', async () => {
    const db = fakeDb({ samples: [sample('a'), sample('b', { lab_source_sample_id: 'a' })], certificates: [cert('a'), cert('b')] })
    expect(await tinLabelsPendingToday(db, now)).toEqual(['a'])
  })

  it('leaves out printed and deleted lots, and yesterday in Santos', async () => {
    const db = fakeDb({
      samples: [sample('p', { tin_label_printed_at: 'x' }), sample('d', { deleted_at: 'x' }), sample('y')],
      certificates: [cert('p'), cert('d'), cert('y', '2026-12-21T02:00:00Z')],
    })
    expect(await tinLabelsPendingToday(db, now)).toEqual([])
  })

  it('keeps to one laboratory when asked, and to every readable one otherwise', async () => {
    const db = fakeDb({ samples: [sample('a'), sample('c', { laboratory_id: 'bun' })], certificates: [cert('a'), cert('c')] })
    expect(await tinLabelsPendingToday(db, now, 'bun')).toEqual(['c'])
    expect(await tinLabelsPendingToday(db, now)).toEqual(['a', 'c'])
  })

  it('throws on a failed read instead of saying nothing is pending', async () => {
    const tables = { samples: [sample('a')], certificates: [cert('a')] }
    await expect(tinLabelsPendingToday(fakeDb(tables, { failing: ['certificates'] }), now)).rejects.toThrow()
  })
})
