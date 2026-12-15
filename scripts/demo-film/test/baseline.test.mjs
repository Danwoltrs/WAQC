import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareBaseline } from '../capture/baseline.mjs'

const before = {
  samples: { count: 100, newest: '2026-12-15T10:00:00Z' },
  sample_events: { count: 40, newest: '2026-12-15T09:00:00Z' },
}

test('identical counts and timestamps mean nothing was written', () => {
  assert.deepEqual(compareBaseline(before, structuredClone(before)), [])
})

test('a new row is reported by table, with both counts', () => {
  const after = structuredClone(before)
  after.sample_events.count = 41
  assert.deepEqual(compareBaseline(before, after), ['sample_events: 40 rows before, 41 after'])
})

test('a changed row is reported even when the count is the same', () => {
  const after = structuredClone(before)
  after.samples.newest = '2026-12-15T11:30:00Z'
  assert.deepEqual(compareBaseline(before, after), ['samples: newest change moved from 2026-12-15T10:00:00Z to 2026-12-15T11:30:00Z'])
})

test('a table missing from the second reading is reported', () => {
  assert.deepEqual(compareBaseline(before, { samples: before.samples }), ['sample_events: not read the second time'])
})
