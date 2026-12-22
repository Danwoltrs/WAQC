/**
 * Test helper: a Supabase client over plain arrays, for the dashboard loaders.
 * Filters are really applied, dotted paths included (`sample.laboratory_id`
 * reads the embedded row), and like PostgREST a read never returns more than
 * 1,000 rows, so a loader that forgets to page fails its test. Not for
 * production code.
 */
type Row = Record<string, any>

const at = (row: Row, path: string): any => path.split('.').reduce<any>((v, k) => (v == null ? undefined : v[k]), row)

export interface FakeQuery { table: string; select: string; filters: Array<{ op: string; column: string; value: unknown }> }

export function fakeDb(tables: Record<string, Row[]>, opts: { failing?: string[] } = {}) {
  const queries: FakeQuery[] = []
  const failing = new Set(opts.failing ?? [])
  const from = (table: string) => {
    const query: FakeQuery = { table, select: '', filters: [] }
    queries.push(query)
    const tests: Array<(r: Row) => boolean> = []
    const orders: Array<{ column: string; ascending: boolean }> = []
    let window: [number, number] = [0, 999]
    let head = false
    let counted = false
    const q: any = {}
    const filter = (op: string, column: string, value: unknown, test: (v: any) => boolean) => {
      query.filters.push({ op, column, value })
      tests.push((r) => test(at(r, column)))
      return q
    }
    q.select = (columns: string, o?: { count?: string; head?: boolean }) => {
      query.select = columns
      head = o?.head === true
      counted = !!o?.count
      return q
    }
    q.eq = (c: string, v: any) => filter('eq', c, v, (x) => x === v)
    q.neq = (c: string, v: any) => filter('neq', c, v, (x) => x != null && x !== v)
    q.in = (c: string, v: any[]) => filter('in', c, v, (x) => v.includes(x))
    q.is = (c: string, v: any) => filter('is', c, v, (x) => (x ?? null) === v)
    q.not = (c: string, op: string, v: any) =>
      filter(`not.${op}`, c, v, (x) =>
        op === 'is' ? (x ?? null) !== v : x != null && !String(v).replace(/[()"]/g, '').split(',').includes(x))
    // The two forms the loaders use: `col.is.null` and `col.not.in.(a,b)`.
    q.or = (expr: string) => {
      const parts = expr.match(/[^,(]+(?:\([^)]*\))?/g) ?? []
      query.filters.push({ op: 'or', column: expr, value: null })
      tests.push((r) =>
        parts.some((p) => {
          const isNull = p.match(/^(.+)\.is\.null$/)
          if (isNull) return at(r, isNull[1]) == null
          const notIn = p.match(/^(.+)\.not\.in\.\((.*)\)$/)
          if (!notIn) throw new Error(`fakeDb.or: ${p}`)
          return at(r, notIn[1]) != null && !notIn[2].split(',').includes(at(r, notIn[1]))
        }))
      return q
    }
    q.gte = (c: string, v: string) => filter('gte', c, v, (x) => x != null && Date.parse(x) >= Date.parse(v))
    q.lt = (c: string, v: string) => filter('lt', c, v, (x) => x != null && Date.parse(x) < Date.parse(v))
    q.lte = (c: string, v: string) => filter('lte', c, v, (x) => x != null && Date.parse(x) <= Date.parse(v))
    q.overlaps = (c: string, v: any[]) => filter('overlaps', c, v, (x) => Array.isArray(x) && x.some((e) => v.includes(e)))
    q.order = (column: string, o?: { ascending?: boolean }) => {
      orders.push({ column, ascending: o?.ascending !== false })
      return q
    }
    q.range = (a: number, b: number) => {
      window = [a, Math.min(b, a + 999)]
      return q
    }
    q.limit = (n: number) => {
      window = [0, Math.min(n, 1000) - 1]
      return q
    }
    const run = () => {
      if (failing.has(table)) return { data: null, error: { code: '57014', message: `${table} timed out` }, count: null }
      const rows = (tables[table] ?? []).filter((r) => tests.every((t) => t(r)))
      const sorted = [...rows].sort((a, b) => {
        for (const o of orders) {
          const c = String(at(a, o.column) ?? '').localeCompare(String(at(b, o.column) ?? ''))
          if (c !== 0) return o.ascending ? c : -c
        }
        return 0
      })
      return { data: head ? null : sorted.slice(window[0], window[1] + 1), error: null, count: counted ? rows.length : null }
    }
    q.maybeSingle = async () => {
      const r = run()
      return { data: r.data?.[0] ?? null, error: r.error }
    }
    q.then = (ok: any, no: any) => Promise.resolve(run()).then(ok, no)
    return q
  }
  return { from, queries } as any
}
