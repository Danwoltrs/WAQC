import { cupRows } from './cups'
import type { CupLayout } from './types'

/**
 * The cups of a lot as they stood on the table, with a callout for every
 * rejected cup: a thin curve from the cup to the defects it was rejected for.
 * Pure geometry in units of a 10-unit cup, shared by the screens (SVG) and
 * the PDF. Callouts of the upper rows go above the cups, the rest below, so
 * a curve never runs through another row; each stack starts just right of
 * its rightmost rejected cup and the curves nest without crossing. Every
 * rejected cup carries how many cuppers rejected it; its label lists every
 * word used on the cup, one per line, with each cupper's intensity.
 */

/** A clean cup (with a darker outline to hold it on white) and a rejected one. */
export const CUP_CLEAN = '#86bf63'
export const CUP_CLEAN_EDGE = '#4f8a3a'
export const CUP_REJECTED = '#c0392b'

/** One defect word named on a cup, with every cupper's intensity. */
export interface CupMapPart {
  name: string
  intensities: number[]
}

export interface CupMapCup {
  cup: number
  /** Cuppers who rejected this cup. */
  flagged: number
  /** What it was rejected for; empty for a clean cup. */
  parts: CupMapPart[]
}

export interface CupMapCallout {
  cup: number
  parts: CupMapPart[]
  /** The parts as plain text, for screen readers and sizing. */
  label: string
  above: boolean
  /** Cubic curve from the cup's edge to the dot. */
  path: string
  dot: [number, number]
  /** One line per word, top to bottom: its left end on its middle line. The dot sits on the line nearest the cup. */
  lines: { part: CupMapPart; x: number; y: number }[]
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
/** Between the words of one cup. */
const SUB = 5.6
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
    w += c >= 0x2e80 ? 1 : /[A-Z]/.test(ch) ? 0.66 : /[0-9]/.test(ch) ? 0.62 : /[ilj.,'()|·]/.test(ch) ? 0.3 : 0.56
  }
  return w * font
}

/** What a rejected cup was rejected for: every word named, with each cupper's intensity. */
export function cupParts(defects: { defect: string; intensities: number[] }[], name: (defect: string) => string): CupMapPart[] {
  return defects.map((d) => ({ name: name(d.defect), intensities: d.intensities }))
}

/** "Phenol (rio) 4 5 6 · Fermented 3": the words, then their intensities. */
export function partsText(parts: CupMapPart[]): string {
  return parts.map((p) => [p.name, ...p.intensities].join(' ')).join(' · ')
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
      parts: byCup.get(cup)?.parts ?? [],
    }))
  })

  const upper = rows.length === 1 ? 0 : Math.ceil(rows.length / 2)
  // nearest the stack first, so the curves nest
  const stack = (above: boolean) =>
    placed
      .filter((c) => c.flagged > 0 && (c.row < upper) === above)
      .sort((a, b) => b.x - a.x || (above ? a.y - b.y : b.y - a.y))

  // Lay each stack out in block units first: the dot's line, then the word lines.
  // A cup's words stack under one curve; the next cup's block follows a LINE on.
  type Laid = { c: (typeof placed)[number]; above: boolean; dotY: number; ys: number[]; dotX: number }
  const laid: Laid[] = []
  for (const above of [true, false]) {
    const marked = stack(above)
    if (!marked.length) continue
    const dotX = marked[0].x + DOT_DX
    let cursor = above ? -FIRST : blockH + FIRST
    for (const c of marked) {
      const n = Math.max(1, c.parts.length)
      // above, the line nearest the cups is the last one; below, the first
      const ys = Array.from({ length: n }, (_, j) => (above ? cursor - (n - 1 - j) * SUB : cursor + j * SUB))
      laid.push({ c, above, dotY: cursor, ys, dotX })
      cursor = above ? cursor - (n - 1) * SUB - LINE : cursor + (n - 1) * SUB + LINE
    }
  }
  const ys = laid.flatMap((l) => l.ys)
  const top = ys.length && Math.min(...ys) < 0 ? -Math.min(...ys) + FONT * 0.65 : 0
  const bottom = ys.length && Math.max(...ys) > blockH ? Math.max(...ys) - blockH + FONT * 0.65 : 0
  const ox = PAD
  const oy = PAD + top
  const P = (x: number, y: number) => `${f(x + ox)} ${f(y + oy)}`

  let right = blockW
  const callouts: CupMapCallout[] = laid.map(({ c, above, dotY, ys: lineYs, dotX }) => {
    const sy = above ? c.y - r : c.y + r
    const textX = dotX + TEXT_DX
    for (const p of c.parts) right = Math.max(right, textX + labelWidth(partsText([p])))
    return {
      cup: c.cup,
      parts: c.parts,
      label: partsText(c.parts),
      above,
      path: `M${P(c.x, sy)} C${P(c.x, sy + (dotY - sy) * 0.8)} ${P(c.x + (dotX - c.x) * 0.3, dotY)} ${P(dotX, dotY)}`,
      dot: [f(dotX + ox), f(dotY + oy)],
      lines: c.parts.map((part, j) => ({ part, x: f(textX + ox), y: f(lineYs[j] + oy) })),
    }
  })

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
