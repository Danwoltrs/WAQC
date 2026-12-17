import { cupRows } from './cups'
import type { CupLayout } from './types'

/**
 * The cups of a lot as they stood on the table, with a callout for every
 * rejected cup: a thin curve from the cup to the defects it was rejected for.
 * Pure geometry in units of a 10-unit cup, shared by the screens (SVG) and
 * the PDF. Callouts of the upper rows go above the cups, the rest below, so
 * a curve never runs through another row; each stack starts just right of
 * its rightmost rejected cup and the curves nest without crossing.
 */

/** A clean cup (with a darker outline to hold it on white) and a rejected one. */
export const CUP_CLEAN = '#86bf63'
export const CUP_CLEAN_EDGE = '#4f8a3a'
export const CUP_REJECTED = '#c0392b'

export interface CupMapCup {
  cup: number
  /** Cuppers who rejected this cup. */
  flagged: number
  /** The defects named, ready to print; empty for a clean cup. */
  label: string
}

export interface CupMapCallout {
  cup: number
  label: string
  above: boolean
  /** Cubic curve from the cup's edge to the dot. */
  path: string
  dot: [number, number]
  /** Left end of the label, on its middle line. */
  text: [number, number]
}

export interface CupMapGeometry {
  width: number
  height: number
  r: number
  font: number
  cups: { cup: number; x: number; y: number; flagged: number }[]
  callouts: CupMapCallout[]
}

const D = 10
const GAP = 3.5
const LINE = 7
const FIRST = 7.5
const FONT = 4.4
const DOT_DX = 4
const TEXT_DX = 2.2
const PAD = 1.5

/** About how wide a label prints, in units: CJK takes a full em. */
export function labelWidth(label: string, font = FONT): number {
  let w = 0
  for (const ch of label) {
    const c = ch.codePointAt(0) ?? 0
    w += c >= 0x2e80 ? 1 : /[A-Z]/.test(ch) ? 0.66 : /[ilj.,'()|]/.test(ch) ? 0.3 : 0.56
  }
  return w * font
}

/**
 * What a rejected cup was rejected for: the defect names, and with more than
 * one defect on the cup, how many cuppers named each.
 */
export function cupLabel(defects: { defect: string; count: number }[], name: (defect: string) => string): string {
  return defects.map((d) => (defects.length > 1 && d.count > 1 ? `${name(d.defect)} ×${d.count}` : name(d.defect))).join(', ')
}

export function cupMapGeometry(cups: CupMapCup[], layout: CupLayout): CupMapGeometry {
  const r = D / 2
  const byCup = new Map(cups.map((c) => [c.cup, c] as const))
  // an upright line is drawn sideways, as on the phones
  const rows = cupRows(cups.length, layout === 'column' ? 'row' : layout)
  const widest = Math.max(1, ...rows.map((row) => row.length))
  const blockW = widest * D + (widest - 1) * GAP
  const blockH = rows.length * D + Math.max(0, rows.length - 1) * GAP

  const placed = rows.flatMap((row, k) => {
    const rowW = row.length * D + (row.length - 1) * GAP
    return row.map((cup, j) => ({
      cup,
      row: k,
      x: (blockW - rowW) / 2 + j * (D + GAP) + r,
      y: k * (D + GAP) + r,
      flagged: byCup.get(cup)?.flagged ?? 0,
      label: byCup.get(cup)?.label ?? '',
    }))
  })

  const upper = rows.length === 1 ? 0 : Math.ceil(rows.length / 2)
  // nearest the stack first, so the curves nest
  const stack = (above: boolean) =>
    placed
      .filter((c) => c.flagged > 0 && (c.row < upper) === above)
      .sort((a, b) => b.x - a.x || (above ? a.y - b.y : b.y - a.y))
  const aboveCups = stack(true)
  const belowCups = stack(false)
  const top = aboveCups.length ? FIRST + (aboveCups.length - 1) * LINE + FONT * 0.65 : 0
  const bottom = belowCups.length ? FIRST + (belowCups.length - 1) * LINE + FONT * 0.65 : 0
  const ox = PAD
  const oy = PAD + top

  let right = blockW
  const callouts: CupMapCallout[] = []
  for (const [above, marked] of [[true, aboveCups], [false, belowCups]] as const) {
    if (!marked.length) continue
    const dotX = marked[0].x + DOT_DX
    marked.forEach((c, k) => {
      const sy = above ? c.y - r : c.y + r
      const ly = above ? -FIRST - k * LINE : blockH + FIRST + k * LINE
      const P = (x: number, y: number) => `${f(x + ox)} ${f(y + oy)}`
      callouts.push({
        cup: c.cup,
        label: c.label,
        above,
        path: `M${P(c.x, sy)} C${P(c.x, sy + (ly - sy) * 0.8)} ${P(c.x + (dotX - c.x) * 0.3, ly)} ${P(dotX, ly)}`,
        dot: [f(dotX + ox), f(ly + oy)],
        text: [f(dotX + TEXT_DX + ox), f(ly + oy)],
      })
      right = Math.max(right, dotX + TEXT_DX + labelWidth(c.label))
    })
  }

  return {
    width: f(right + PAD * 2),
    height: f(top + blockH + bottom + PAD * 2),
    r,
    font: FONT,
    cups: placed.map((c) => ({ cup: c.cup, x: f(c.x + ox), y: f(c.y + oy), flagged: c.flagged })),
    callouts,
  }
}

const f = (n: number) => Math.round(n * 100) / 100
