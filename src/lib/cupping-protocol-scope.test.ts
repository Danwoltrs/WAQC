import { describe, it, expect } from 'vitest'
import {
  cvaQualityIds,
  cvaSampleIds,
  excludeCvaScores,
  excludeCvaSessions,
  isCvaScoreRow,
} from './cupping-protocol-scope'
import { IN_CHUNK_SIZE } from './supabase-in-chunks'

/** Records the filters a chain was asked for, then hands the chain back. */
function spyBuilder() {
  const calls: Array<[string, unknown[]]> = []
  const chain: any = {
    calls,
    neq: (...args: unknown[]) => { calls.push(['neq', args]); return chain },
    or: (...args: unknown[]) => { calls.push(['or', args]); return chain },
  }
  return chain
}

describe('excludeCvaSessions', () => {
  it('filters the CVA session type out and stays chainable', () => {
    const b = spyBuilder()
    expect(excludeCvaSessions(b)).toBe(b)
    expect(b.calls).toEqual([['neq', ['session_type', 'cva']]])
  })
})

describe('excludeCvaScores', () => {
  it('keeps rows whose protocol is null or is not cva', () => {
    const b = spyBuilder()
    expect(excludeCvaScores(b)).toBe(b)
    expect(b.calls).toEqual([['or', ['protocol.is.null,protocol.neq.cva']]])
  })

  it('keeps the commodity rows, which carry no protocol at all', () => {
    // The null branch is what actually matches today — every commodity write
    // leaves protocol unset, so a filter of `protocol.neq.cva` alone would
    // discard every real row (SQL: NULL <> 'cva' is NULL, not true).
    expect(isCvaScoreRow({ protocol: null })).toBe(false)
    expect(isCvaScoreRow({})).toBe(false)
    expect(isCvaScoreRow(undefined)).toBe(false)
  })

  it('identifies a specialty row', () => {
    expect(isCvaScoreRow({ protocol: 'cva' })).toBe(true)
  })
})

/**
 * A stand-in for the Supabase builder, keyed by table. Each table answers one
 * `.select().in()` (plus an optional `.eq()`) — exactly the shape cvaSampleIds
 * uses to walk sample -> quality -> template.
 */
function fakeDb(
  tables: Record<string, { rows: any[]; error?: { message: string }; failRequest?: number }>,
) {
  // The id list each `.in()` request carried, per table, in order.
  const requests: Record<string, any[][]> = {}
  return {
    requests,
    from(table: string) {
      const entry = tables[table] ?? { rows: [] }
      const filters: Array<(r: any) => boolean> = []
      const builder: any = {
        select: () => builder,
        in: (col: string, values: any[]) => {
          ;(requests[table] ??= []).push(values)
          filters.push((r) => values.includes(r[col]))
          return builder
        },
        eq: (col: string, value: any) => { filters.push((r) => r[col] === value); return builder },
        then: (resolve: (v: any) => void) =>
          resolve(entry.error || (entry.failRequest !== undefined && entry.failRequest === requests[table]?.length)
            ? { data: null, error: entry.error ?? { message: 'boom' } }
            : { data: entry.rows.filter((r) => filters.every((f) => f(r))), error: null }),
      }
      return builder
    },
  }
}

const WORLD = {
  samples: { rows: [
    { id: 'spec-1', quality_spec_id: 'q-cva' },
    { id: 'com-1', quality_spec_id: 'q-com' },
    { id: 'none-1', quality_spec_id: null },
  ] },
  client_qualities: { rows: [
    { id: 'q-cva', template_id: 't-cva' },
    { id: 'q-com', template_id: 't-com' },
  ] },
  quality_templates: { rows: [
    { id: 't-cva', methodology: 'cva' },
    { id: 't-com', methodology: 'commodity' },
  ] },
}

describe('cvaSampleIds', () => {
  it('picks out the lots whose quality sits on a CVA template', async () => {
    // The miss that put SAN-00762/26 on the commodity grid: being specialty is
    // a property of the QUALITY, so it can only be resolved through the
    // template — nothing on the sample row says so.
    expect(await cvaSampleIds(fakeDb(WORLD), ['spec-1', 'com-1', 'none-1'])).toEqual(new Set(['spec-1']))
  })

  it('leaves a commodity-only assignment untouched', async () => {
    expect(await cvaSampleIds(fakeDb(WORLD), ['com-1'])).toEqual(new Set())
  })

  it('treats a sample with no quality as commodity rather than guessing', async () => {
    expect(await cvaSampleIds(fakeDb(WORLD), ['none-1'])).toEqual(new Set())
  })

  it('asks nothing of the database for an empty list', async () => {
    expect(await cvaSampleIds(fakeDb({}), [])).toEqual(new Set())
  })

  it('throws rather than reporting "no specialty lots" when a query fails', async () => {
    // Failing OPEN would route specialty lots straight onto the commodity grid
    // — the very bug this guards. The caller turns the throw into a 500.
    const broken = fakeDb({ ...WORLD, samples: { rows: [], error: { message: 'boom' } } })
    await expect(cvaSampleIds(broken, ['spec-1'])).rejects.toThrow(/boom/)
  })

  // The /cupping queue and every CVA-screen scan run this. A single `.in()`
  // past ~600 ids crosses the proxy's request-URI limit and both cupping
  // screens go empty, so every id list is read in chunks.
  describe('a long list', () => {
    const n = IN_CHUNK_SIZE * 2 + 5
    const ids = Array.from({ length: n }, (_, i) => `s-${i}`)
    // Each lot on its own quality, so the quality list is as long as the lot list.
    const world = () => ({
      samples: { rows: ids.map((id, i) => ({ id, quality_spec_id: `q-${i}` })) },
      client_qualities: { rows: ids.map((_, i) => ({ id: `q-${i}`, template_id: i % 2 ? 't-cva' : 't-com' })) },
      quality_templates: WORLD.quality_templates,
    })

    it('is read in more than one request, every request within the chunk size, and merged', async () => {
      const db = fakeDb(world())
      const out = await cvaSampleIds(db, ids)

      expect(db.requests.samples.length).toBeGreaterThan(1)
      expect(db.requests.client_qualities.length).toBeGreaterThan(1)
      for (const table of ['samples', 'client_qualities', 'quality_templates']) {
        for (const request of db.requests[table]) expect(request.length).toBeLessThanOrEqual(IN_CHUNK_SIZE)
      }
      expect(db.requests.samples.flat()).toEqual(ids)
      expect(out).toEqual(new Set(ids.filter((_, i) => i % 2)))
    })

    it('still throws when a later chunk fails', async () => {
      const db = fakeDb({ ...world(), samples: { ...world().samples, failRequest: 2 } })
      await expect(cvaSampleIds(db, ids)).rejects.toThrow(/boom/)
    })
  })
})

describe('cvaQualityIds', () => {
  // The CVA picker's Add sample offers only these: a lot is specialty because
  // its quality sits on a CVA template, so the intake must not let any other
  // quality through.
  it('lists the qualities that sit on a CVA template', async () => {
    expect(await cvaQualityIds(fakeDb(WORLD))).toEqual(new Set(['q-cva']))
  })

  it('is empty when no template is CVA', async () => {
    const commodityOnly = { ...WORLD, quality_templates: { rows: [{ id: 't-com', methodology: 'commodity' }] } }
    expect(await cvaQualityIds(fakeDb(commodityOnly))).toEqual(new Set())
  })

  it('throws rather than reporting "no specialty qualities" when a query fails', async () => {
    const broken = fakeDb({ ...WORLD, client_qualities: { rows: [], error: { message: 'boom' } } })
    await expect(cvaQualityIds(broken)).rejects.toThrow(/boom/)
  })
})
