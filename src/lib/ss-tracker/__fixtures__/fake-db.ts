/**
 * Test-only PostgREST stand-in for the request send: seeded rows per table,
 * .eq/.is/.not(col, 'is', null)/.in filters, .maybeSingle/.single, and inserts
 * that append to the seed (with an id) and are recorded in `inserts`.
 * `failInsert(table)` answers an insert with `{ error }`, as supabase-js does,
 * and records nothing. A select naming `tracking_number` throws: the internal
 * sample number never leaves the server.
 */
export type Row = Record<string, any>

export function fakeDb(rows: Record<string, Row[]>, opts: { failInsert?: (table: string) => boolean } = {}) {
  const inserts: Array<{ table: string; rows: Row[] }> = []
  const selects: Array<{ table: string; columns: string }> = []
  let nextId = 1
  return {
    rows, inserts, selects,
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      let pending: Row[] | null = null
      const settle = () => {
        if (pending) {
          if (opts.failInsert?.(table)) return { data: null, error: { message: `${table} insert failed`, code: 'XX000' } }
          const added = pending.map((r) => ({ id: `${table}-${nextId++}`, ...r }))
          ;(rows[table] ??= []).push(...added)
          inserts.push({ table, rows: added })
          return { data: added.map((r) => ({ ...r })), error: null }
        }
        return { data: (rows[table] ?? []).filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r })), error: null }
      }
      const chain: any = {
        select(c?: string) {
          if (c && /tracking_number/.test(c)) throw new Error(`fake db: ${table} select names tracking_number`)
          if (c && !pending) selects.push({ table, columns: c })
          return chain
        },
        insert(v: Row | Row[]) { pending = Array.isArray(v) ? v : [v]; return chain },
        eq(col: string, v: unknown) { filters.push((r) => r[col] === v); return chain },
        is(col: string, v: unknown) { filters.push((r) => (r[col] ?? null) === v); return chain },
        not(col: string, op: string, v: unknown) {
          if (op !== 'is' || v !== null) throw new Error(`fake db: not.${op}`)
          filters.push((r) => r[col] != null)
          return chain
        },
        in(col: string, vs: unknown[]) { filters.push((r) => vs.includes(r[col])); return chain },
        maybeSingle: async () => { const s = settle(); return s.error ? s : { data: s.data![0] ?? null, error: null } },
        single: async () => {
          const s = settle()
          if (s.error) return s
          return s.data!.length === 1 ? { data: s.data![0], error: null } : { data: null, error: { message: 'not one row', code: 'PGRST116' } }
        },
        then(ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) { return Promise.resolve(settle()).then(ok, ko) },
      }
      return chain
    },
  }
}
