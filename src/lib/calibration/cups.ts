import type { CupLayout } from './types'

const range = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k)

/**
 * The cups of one lot as rows, top to bottom, numbered in reading order, so
 * the phone mirrors the table. Two rows put the odd cup in the first row; a
 * pyramid is two rows the other way up, the odd cup in the second (2 over 3);
 * a triangle grows 1, 2, 3, 4 from its apex and its last row may be short.
 */
export function cupRows(cups: number, layout: CupLayout): number[][] {
  const n = Math.max(0, Math.floor(cups))
  if (!n) return []
  switch (layout) {
    case 'column':
      return range(1, n).map((c) => [c])
    case 'two_rows': {
      const top = Math.ceil(n / 2)
      return n > 1 ? [range(1, top), range(top + 1, n - top)] : [[1]]
    }
    case 'pyramid': {
      const top = Math.floor(n / 2)
      return n > 1 ? [range(1, top), range(top + 1, n - top)] : [[1]]
    }
    case 'triangle': {
      const rows: number[][] = []
      for (let c = 1, len = 1; c <= n; c += len, len++) rows.push(range(c, Math.min(len, n - c + 1)))
      return rows
    }
    default:
      return [range(1, n)]
  }
}
