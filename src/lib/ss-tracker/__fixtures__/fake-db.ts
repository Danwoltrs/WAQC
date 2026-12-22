/**
 * Test-only PostgREST stand-in for the tracker's writes: seeded rows per table,
 * .eq/.is/.not(col, 'is', null)/.in filters, .order/.limit on reads, .maybeSingle/.single, inserts
 * that append to the seed (with an id) and are recorded in `inserts`, upserts
 * that merge the given columns into the row with the same `onConflict` value,
 * or leave that row as it is with `ignoreDuplicates` (ON CONFLICT DO NOTHING),
 * else append it (recorded in `upserts`), and updates of the filtered rows
 * (recorded in `updates`). An upsert or update answers with rows only when
 * `.select()` follows it, as supabase-js does.
 * `failInsert(table)` answers an insert with `{ error }`, as supabase-js does,
 * and records nothing; `failWrite(table)` does the same for upserts and updates.
 * A select naming `tracking_number` throws: the internal sample number never
 * leaves the server.
 */
export type Row = Record<string, any>

export function fakeDb(
  rows: Record<string, Row[]>,
  opts: { failInsert?: (table: string) => boolean; failWrite?: (table: string) => boolean } = {},
) {
  const inserts: Array<{ table: string; rows: Row[] }> = []
  const upserts: Array<{ table: string; rows: Row[]; ignoreDuplicates?: true }> = []
  const updates: Array<{ table: string; values: Row; ids: unknown[] }> = []
  const selects: Array<{ table: string; columns: string }> = []
  let nextId = 1
  return {
    rows, inserts, upserts, updates, selects,
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      let pending: Row[] | null = null
      let upsert: { rows: Row[]; key: string; ignoreDuplicates: boolean } | null = null
      let patch: Row | null = null
      let returning = false
      const sorts: Array<{ col: string; ascending: boolean }> = []
      let limit: number | null = null
      const writeFailed = () => ({ data: null, error: { message: `${table} write failed`, code: 'XX000' } })
      const answer = (saved: Row[]) => ({ data: returning ? saved.map((r) => ({ ...r })) : null, error: null })
      const settle = () => {
        if (pending) {
          if (opts.failInsert?.(table)) return { data: null, error: { message: `${table} insert failed`, code: 'XX000' } }
          const added = pending.map((r) => ({ id: `${table}-${nextId++}`, ...r }))
          ;(rows[table] ??= []).push(...added)
          inserts.push({ table, rows: added })
          return { data: added.map((r) => ({ ...r })), error: null }
        }
        if (upsert) {
          if (opts.failWrite?.(table)) return writeFailed()
          const target = (rows[table] ??= [])
          const { key, ignoreDuplicates } = upsert
          const saved: Row[] = []
          for (const r of upsert.rows) {
            const found = r[key] == null ? undefined : target.find((t) => t[key] === r[key])
            // DO NOTHING on a conflict: the row stays and is not returned.
            if (found && ignoreDuplicates) continue
            if (found) saved.push(Object.assign(found, r))
            else {
              const added = { ...r }
              target.push(added)
              saved.push(added)
            }
          }
          upserts.push({ table, rows: upsert.rows.map((r) => ({ ...r })), ...(ignoreDuplicates ? { ignoreDuplicates: true as const } : {}) })
          return answer(saved)
        }
        if (patch) {
          if (opts.failWrite?.(table)) return writeFailed()
          const hit = (rows[table] ?? []).filter((r) => filters.every((f) => f(r)))
          for (const r of hit) Object.assign(r, patch)
          updates.push({ table, values: { ...patch }, ids: hit.map((r) => r.id) })
          return answer(hit)
        }
        const found = (rows[table] ?? []).filter((r) => filters.every((f) => f(r))).map((r) => ({ ...r }))
        for (const { col, ascending } of [...sorts].reverse()) {
          found.sort((a, b) => (a[col] === b[col] ? 0 : (a[col] < b[col]) === ascending ? -1 : 1))
        }
        return { data: limit == null ? found : found.slice(0, limit), error: null }
      }
      const chain: any = {
        select(c?: string) {
          if (c && /tracking_number/.test(c)) throw new Error(`fake db: ${table} select names tracking_number`)
          if (upsert || patch) returning = true
          else if (c && !pending) selects.push({ table, columns: c })
          return chain
        },
        insert(v: Row | Row[]) { pending = Array.isArray(v) ? v : [v]; return chain },
        upsert(v: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) {
          upsert = { rows: Array.isArray(v) ? v : [v], key: o?.onConflict ?? 'id', ignoreDuplicates: o?.ignoreDuplicates === true }
          return chain
        },
        update(v: Row) { patch = v; return chain },
        eq(col: string, v: unknown) { filters.push((r) => r[col] === v); return chain },
        is(col: string, v: unknown) { filters.push((r) => (r[col] ?? null) === v); return chain },
        not(col: string, op: string, v: unknown) {
          if (op !== 'is' || v !== null) throw new Error(`fake db: not.${op}`)
          filters.push((r) => r[col] != null)
          return chain
        },
        in(col: string, vs: unknown[]) { filters.push((r) => vs.includes(r[col])); return chain },
        order(col: string, o?: { ascending?: boolean }) { sorts.push({ col, ascending: o?.ascending !== false }); return chain },
        limit(n: number) { limit = n; return chain },
        maybeSingle: async () => { const s = settle(); return s.error ? s : { data: s.data?.[0] ?? null, error: null } },
        single: async () => {
          const s = settle()
          if (s.error) return s
          return s.data?.length === 1 ? { data: s.data[0], error: null } : { data: null, error: { message: 'not one row', code: 'PGRST116' } }
        },
        then(ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) { return Promise.resolve(settle()).then(ok, ko) },
      }
      return chain
    },
  }
}
