/**
 * The score slider on a phone sits in a page people scroll. A finger that
 * lands on it may be scrolling past: nothing changes until the finger has
 * moved sideways, clearly more than up or down. A tap or a scroll never
 * moves a score.
 */

/** Pixels a finger moves before its intent counts. */
export const INTENT_PX = 8

/** What a touch that has moved (dx, dy) from where it landed is doing, or null while it is still too small to tell. */
export function sliderIntent(dx: number, dy: number): 'drag' | 'scroll' | null {
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax < INTENT_PX && ay < INTENT_PX) return null
  return ax > ay * 1.2 ? 'drag' : 'scroll'
}

/**
 * The step under a finger at `x` on a track from `left`, `width` wide, of
 * `steps` stops; the thumb's centre runs from `thumb / 2` in at either end,
 * as a native range input's does.
 */
export function stepAt(x: number, left: number, width: number, steps: number, thumb = 28): number {
  if (steps < 2) return 0
  const run = Math.max(1, width - thumb)
  const frac = Math.min(1, Math.max(0, (x - left - thumb / 2) / run))
  return Math.round(frac * (steps - 1))
}
