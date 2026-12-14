// src/lib/portal/search-fold.ts

/** Lower case without accents, so a portal search for "cooxupe" finds "Cooxupé". */
export function foldForSearch(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}
