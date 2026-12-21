import { describe, expect, it } from 'vitest'
import { builtinForm } from './forms'
import { toSession } from './server'

const row = {
  id: 's1',
  code: 'abc',
  title: 'T',
  session_date: '2026-12-19',
  status: 'open',
  cups_per_sample: 5,
  form: builtinForm('sca-standard'),
  created_at: '2026-12-19T00:00:00Z',
}

describe('toSession trip fields', () => {
  it('maps the trip and the visit', () => {
    const s = toSession({ ...row, trip_id: 't1', trip_plan_item_id: 'i1' })!
    expect(s.trip_id).toBe('t1')
    expect(s.trip_plan_item_id).toBe('i1')
  })
  it('defaults both to null', () => {
    const s = toSession(row)!
    expect(s.trip_id).toBeNull()
    expect(s.trip_plan_item_id).toBeNull()
  })
})
