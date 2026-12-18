import type { CupLayout } from './types'

const range = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k)

/**
 * The cups of one lot as rows, top to bottom, numbered in reading order, so
 * the phone mirrors the table. Two rows put the odd cup in the first row; a
 * pyramid is two rows the other way up, the odd cup in the second (2 over 3);
 * a triangle stands on its base, the widest row, each row above one cup
 * shorter, so only the top may be short: 1, 2, 3, 4 for ten, 3, 4, 5 for twelve.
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
      let base = 1
      while ((base * (base + 1)) / 2 < n) base++
      // from the base up, each row one shorter, until the cups run out
      const lengths: number[] = []
      for (let len = base, left = n; left > 0; len--) {
        const take = Math.min(len, left)
        lengths.unshift(take)
        left -= take
      }
      let next = 1
      return lengths.map((len) => {
        const row = range(next, len)
        next += len
        return row
      })
    }
    default:
      return [range(1, n)]
  }
}
