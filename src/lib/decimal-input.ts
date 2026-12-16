/**
 * Typed decimals in score boxes. A phone's decimal keypad shows the
 * separator of its region, and in Brazil and most of Europe that is a comma,
 * so a box has to take "3,25" as readily as "3.25".
 */

/** What a decimal box accepts while it is being typed: digits with at most one '.' or ','. */
export const DECIMAL_TYPING = /^\d*[.,]?\d*$/

/** The number in typed text, comma or dot as the separator; NaN when there is none. */
export function parseDecimal(text: string): number {
  const t = text.trim().replace(',', '.')
  if (t === '' || t === '.') return NaN
  return Number(t)
}
