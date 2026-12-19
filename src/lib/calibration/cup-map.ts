import { cupRows } from './cups'
import type { CupLayout } from './types'

/**
 * The cups of a lot as they stood on the table, with a label for every
 * rejected cup: the defects it was rejected for, side by side in a band just
 * past the cups, each joined to its cup by a thin line. Pure geometry in units
 * of a 10-unit cup, shared by the screens (SVG) and the PDF.
 *
 * Labels of the upper rows sit above the cups, the rest below, so a line
 * never has to cross the table; a line from an inner row threads the gap
 * between the cups of the rows it passes. The labels keep the order of their
 * cups, so no two lines cross, and sit as near under their cups as the room
 * allows; when they would spread too far, every other one drops to a second
 * band and its line runs down between the labels of the first. Every rejected
 * cup carries how many cuppers rejected it; its label lists every word used
 * on the cup, one per line: how many cuppers named it ("2× Moldy"), then
 * each cupper's intensity. With the names shown, each cupper goes on a small
 * line under the word, with their intensity ("Kevin 2 · Celia 4").
 */

/** A clean cup (with a darker outline to hold it on white) and a rejected one. */
export const CUP_CLEAN = '#86bf63'
export const CUP_CLEAN_EDGE = '#4f8a3a'
export const CUP_REJECTED = '#c0392b'

/** One defect word named on a cup, with every cupper's intensity. */
export interface CupMapPart {
  name: string
  intensities: number[]
  /** With the names shown: who gave each intensity, in the same order. */
  who?: string[]
}

/** A small line under a word: cuppers who named it, each with their intensity. */
export interface CupMapWhoLine {
  x: number
  /** The middle line, as for the words. */
  y: number
  items: { name: string; intensity: number }[]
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
  /** The label sits above the cups (upper rows) rather than below. */
  above: boolean
  /** 0 for the band next to the cups, 1 for the band past it. */
  tier: 0 | 1
  /** From the cup's edge to the dot by its label: straight runs joined by smooth bends. */
  path: string
  dot: [number, number]
  /** About how wide the label prints, in units; the dot sits over its middle. */
  width: number
  /** Where every line's "2×" ends: they stand right-aligned in a column of their own. */
  prefix: number
  /** One line per word, top to bottom: the word starts at x, y is its middle line. */
  lines: { part: CupMapPart; x: number; y: number }[]
  /** With the names shown: under each word, who named it. */
  who: CupMapWhoLine[]
}

export interface CupMapGeometry {
  width: number
  height: number
  r: number
  font: number
  /** The "2×" before each word, smaller than the word. */
  prefixFont: number
  /** The names under the words. */
  whoFont: number
  cups: { cup: number; x: number; y: number; flagged: number }[]
  callouts: CupMapCallout[]
}

const D = 10
const GAP = 3.5
/** Between the words of one cup. */
const SUB = 5.6
const FONT = 4.4
/** The "2×" before a word, and the room between it and the word. */
const PREFIX_FONT = 3.2
const PREFIX_GAP = 1
/** The names under a word: their size, line to line, and how wide a line may run. */
const WHO_FONT = 3.2
const WHO_STEP = 4.1
const WHO_WIDTH = 48
/** Between two labels side by side. */
const SIDE = 5
/** How close a line may pass another cup. */
const CLEAR = 0.8
/** The dot sits this far off its label. */
const DOT = 1.2
/** How wide the labels may spread before every other one drops a band. */
const SPREAD = 90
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

/**
 * What a rejected cup was rejected for: every word named, with each cupper's
 * intensity; and who gave it when `who` names the cuppers (the names shown).
 */
export function cupParts(
  defects: { defect: string; intensities: number[]; by?: string[] }[],
  name: (defect: string) => string,
  who?: Map<string, string>,
): CupMapPart[] {
  return defects.map((d) =>
    who && d.by?.length === d.intensities.length
      ? { name: name(d.defect), intensities: d.intensities, who: d.by.map((id) => who.get(id) || '–') }
      : { name: name(d.defect), intensities: d.intensities },
  )
}

/**
 * Cuppers by first name for the cup map, with a last initial where two
 * share one; nobody without a name (a guest's copy with the names hidden).
 */
export function cupperNames(people: { id: string; name: string }[]): Map<string, string> | undefined {
  const named = people.filter((p) => p.name.trim())
  if (!named.length) return undefined
  const words = (p: { name: string }) => p.name.trim().split(/\s+/)
  const firsts = new Map<string, number>()
  for (const p of named) firsts.set(words(p)[0], (firsts.get(words(p)[0]) ?? 0) + 1)
  return new Map(
    named.map((p) => {
      const [first, ...rest] = words(p)
      const last = rest[rest.length - 1]
      return [p.id, (firsts.get(first) ?? 0) > 1 && last ? `${first} ${[...last][0]}.` : first]
    }),
  )
}

/** "Kevin 2", as a line of names prints it. */
function whoItem(name: string, intensity: number): string {
  return `${name} ${intensity}`
}

/** The cuppers under a word, wrapped into lines no wider than `room`. */
export function whoLines(part: CupMapPart, room: number): { name: string; intensity: number }[][] {
  if (!part.who?.length) return []
  const sep = labelWidth(' · ', WHO_FONT)
  const lines: { name: string; intensity: number }[][] = []
  let w = 0
  part.who.forEach((name, k) => {
    const item = { name, intensity: part.intensities[k] }
    const iw = labelWidth(whoItem(name, item.intensity), WHO_FONT)
    const line = lines[lines.length - 1]
    if (line && w + sep + iw <= room) {
      line.push(item)
      w += sep + iw
    } else {
      lines.push([item])
      w = iw
    }
  })
  return lines
}

/** How wide a line of names prints. */
function whoWidth(items: { name: string; intensity: number }[]): number {
  return labelWidth(items.map((it) => whoItem(it.name, it.intensity)).join(' · '), WHO_FONT)
}

/** How many cuppers named the word: "2×". */
export function cuppersPrefix(part: CupMapPart): string {
  return `${part.intensities.length}×`
}

/** The word and each cupper's intensity: "Phenol (rio) 4 5 6". */
export function partWords(part: CupMapPart): string {
  return [part.name, ...part.intensities].join(' ')
}

/** "3× Phenol (rio) 4 5 6 · 1× Fermented 3": how many cuppers, the word, then their intensities (and who, when named). */
export function partsText(parts: CupMapPart[]): string {
  return parts
    .map((p) => (p.who ? `${cuppersPrefix(p)} ${p.name} (${p.who.map((n, k) => whoItem(n, p.intensities[k])).join(', ')})` : `${cuppersPrefix(p)} ${partWords(p)}`))
    .join(' · ')
}

type Pt = [number, number]

/**
 * Labels side by side in the order given, each as near its wanted centre as
 * the others allow, all within [lo, hi]: runs of labels that would overlap
 * are packed together and centred on what their labels want.
 */
export function packLabels(want: number[], widths: number[], lo: number, hi: number, gap = SIDE): number[] {
  type Run = { first: number; last: number; start: number; span: number }
  const runs: Run[] = []
  const place = (run: Run) => {
    let sum = 0
    let offset = 0
    for (let k = run.first; k <= run.last; k++) {
      sum += want[k] - offset - widths[k] / 2
      offset += widths[k] + gap
    }
    run.start = Math.min(Math.max(sum / (run.last - run.first + 1), lo), hi - run.span)
  }
  want.forEach((_, k) => {
    const run: Run = { first: k, last: k, start: 0, span: widths[k] }
    place(run)
    runs.push(run)
    while (runs.length > 1) {
      const a = runs[runs.length - 2]
      const b = runs[runs.length - 1]
      if (a.start + a.span + gap <= b.start + 1e-9) break
      runs.splice(-2, 2, { first: a.first, last: b.last, start: 0, span: a.span + gap + b.span })
      place(runs[runs.length - 1])
    }
  })
  const centres: number[] = []
  for (const run of runs) {
    let x = run.start
    for (let k = run.first; k <= run.last; k++) {
      centres.push(x + widths[k] / 2)
      x += widths[k] + gap
    }
  }
  return centres
}

/** Straight where x holds, a smooth bend (upright at both ends) where it moves. */
function pathThrough(points: Pt[]): string {
  const pts = points.filter((p, k) => k === 0 || p[0] !== points[k - 1][0] || p[1] !== points[k - 1][1])
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1]
    const [bx, by] = pts[k]
    if (Math.abs(ax - bx) < 0.01) d += ` L${f(bx)} ${f(by)}`
    else {
      const my = (ay + by) / 2
      d += ` C${f(ax)} ${f(my)} ${f(bx)} ${f(my)} ${f(bx)} ${f(by)}`
    }
  }
  return d
}

export function cupMapGeometry(cups: CupMapCup[], layout: CupLayout): CupMapGeometry {
  const r = D / 2
  const byCup = new Map(cups.map((c) => [c.cup, c] as const))
  // an upright line is drawn sideways, as on the phones
  const rows = cupRows(cups.length, layout === 'column' ? 'row' : layout)
  const widest = Math.max(1, ...rows.map((row) => row.length))
  const blockW = widest * D + (widest - 1) * GAP
  const blockH = rows.length * D + Math.max(0, rows.length - 1) * GAP
  const mid = blockW / 2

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

  /** Where a line at x can pass row k: x itself, or the nearer side of the cup in the way (outwards on a tie). */
  const passRow = (k: number, x: number) => {
    const blocking = placed
      .filter((c) => c.row === k)
      .map((c) => [c.x - r - CLEAR, c.x + r + CLEAR] as const)
      .sort((a, b) => a[0] - b[0])
    // cups touching, or nearly, block as one
    const merged: [number, number][] = []
    for (const [a, b] of blocking) {
      const last = merged[merged.length - 1]
      if (last && a <= last[1]) last[1] = Math.max(last[1], b)
      else merged.push([a, b])
    }
    const hit = merged.find(([a, b]) => x > a && x < b)
    if (!hit) return x
    const [a, b] = hit
    return x - a < b - x || (x - a === b - x && x <= mid) ? a : b
  }

  const upper = rows.length === 1 ? 0 : Math.ceil(rows.length / 2)
  const rowTop = (k: number) => k * (D + GAP)

  const callouts: (Omit<CupMapCallout, 'path'> & { points: Pt[] })[] = []
  const extentX: number[] = [0, blockW]
  const extentY: number[] = [0, blockH]

  for (const above of [true, false]) {
    // outward from the cups: down below them, up above them
    const out = above ? -1 : 1
    const edge = above ? 0 : blockH
    const marked = placed.filter((c) => c.flagged > 0 && (c.row < upper) === above)
    if (!marked.length) continue

    // each line leaves its cup outwards and threads the rows on its way out
    const routed = marked.map((c) => {
      const route: Pt[] = [[c.x, c.y + out * r]]
      let x = c.x
      const passing = above ? Array.from({ length: c.row }, (_, j) => c.row - 1 - j) : Array.from({ length: rows.length - 1 - c.row }, (_, j) => c.row + 1 + j)
      for (const k of passing) {
        x = passRow(k, x)
        const near = above ? rowTop(k) + D : rowTop(k)
        route.push([x, near], [x, near + out * D])
      }
      route.push([x, edge])
      return { c, route, exit: x }
    })
    routed.sort((a, b) => a.exit - b.exit || a.c.x - b.c.x)

    // the "2×" column, then the words, left-aligned under each other; with
    // the names, the word alone and who named it on small lines under it
    const sizes = routed.map(({ c }) => {
      const prefix = Math.max(0, ...c.parts.map((p) => labelWidth(cuppersPrefix(p), PREFIX_FONT)))
      const who = c.parts.map((p) => whoLines(p, Math.max(WHO_WIDTH, labelWidth(p.name))))
      const words = Math.max(FONT, ...c.parts.map((p) => labelWidth(p.who ? p.name : partWords(p))), ...who.flat().map((l) => whoWidth(l)))
      // each word's top, from the label's top
      const tops: number[] = []
      let h = 0
      c.parts.forEach((_, j) => {
        if (j) h += SUB - FONT
        tops.push(h)
        h += FONT + who[j].length * WHO_STEP
      })
      return { prefix, w: prefix + PREFIX_GAP + words, h, tops, who }
    })
    const span = (ks: number[]) => ks.reduce((s, k) => s + sizes[k].w, 0) + Math.max(0, ks.length - 1) * SIDE
    const all = routed.map((_, k) => k)
    const twoBands = routed.length > 2 && span(all) > Math.max(blockW, SPREAD)
    const tierOf = (k: number): 0 | 1 => (twoBands && k % 2 === 1 ? 1 : 0)

    // centre each band on the cups, as wide as it must be
    const centres: number[] = []
    for (const tier of [0, 1] as const) {
      const ks = all.filter((k) => tierOf(k) === tier)
      if (!ks.length) continue
      const room = Math.max(blockW, span(ks))
      const lo = mid - room / 2
      const packed = packLabels(
        ks.map((k) => routed[k].exit),
        ks.map((k) => sizes[k].w),
        lo,
        lo + room,
      )
      ks.forEach((k, j) => (centres[k] = packed[j]))
    }

    // a line to the far band runs down the gap between its neighbours in the near band
    const lane = (k: number) => {
      const left = k > 0 ? centres[k - 1] + sizes[k - 1].w / 2 + SIDE / 2 : -Infinity
      const right = k < routed.length - 1 ? centres[k + 1] - sizes[k + 1].w / 2 - SIDE / 2 : Infinity
      return Math.min(Math.max(routed[k].exit, left), right)
    }
    const near = all.filter((k) => tierOf(k) === 0)
    const far = all.filter((k) => tierOf(k) === 1)
    // the bands stand off far enough for the bends to stay gentle
    const drift = (ks: number[], from: (k: number) => number) => Math.max(0, ...ks.map((k) => Math.abs(centres[k] - from(k))))
    const band0 = Math.min(16, Math.max(9, 0.35 * Math.max(drift(near, (k) => routed[k].exit), drift(far, (k) => routed[k].exit + centres[k] - lane(k)))))
    const deep0 = Math.max(0, ...near.map((k) => sizes[k].h))
    const band1 = band0 + deep0 + Math.min(14, Math.max(5, 0.35 * drift(far, lane)))

    routed.forEach(({ c, route }, k) => {
      const tier = tierOf(k)
      const { w, h, prefix, tops, who } = sizes[k]
      const cx = centres[k]
      const left = cx - w / 2
      const from = edge + out * (tier ? band1 : band0)
      const dot: Pt = [cx, from - out * DOT]
      const points = [...route]
      if (tier) {
        const x = lane(k)
        points.push([x, edge + out * (band0 - DOT)], [x, edge + out * (band0 + deep0)])
      }
      points.push(dot)
      // reading order top to bottom; above the cups the last word is nearest them
      const top = above ? from - h : from
      const x = f(left + prefix + PREFIX_GAP)
      const lines = c.parts.map((part, j) => ({ part, x, y: f(top + tops[j] + FONT / 2) }))
      const whoAt = c.parts.flatMap((_, j) => who[j].map((items, m) => ({ x, y: f(top + tops[j] + FONT + (m + 0.5) * WHO_STEP), items })))
      extentX.push(cx - w / 2, cx + w / 2)
      extentY.push(from, from + out * h)
      callouts.push({ cup: c.cup, parts: c.parts, label: partsText(c.parts), above, tier, points, dot, width: f(w), prefix: left + prefix, lines, who: whoAt })
    })
  }

  // shift everything onto the drawing
  const minX = Math.min(...extentX)
  const minY = Math.min(...extentY)
  const ox = PAD - minX
  const oy = PAD - minY

  return {
    width: f(Math.max(...extentX) - minX + PAD * 2),
    height: f(Math.max(...extentY) - minY + PAD * 2),
    r,
    font: FONT,
    prefixFont: PREFIX_FONT,
    whoFont: WHO_FONT,
    cups: placed.map((c) => ({ cup: c.cup, x: f(c.x + ox), y: f(c.y + oy), flagged: c.flagged })),
    callouts: callouts.map(({ points, ...c }) => ({
      ...c,
      path: pathThrough(points.map(([x, y]): Pt => [x + ox, y + oy])),
      dot: [f(c.dot[0] + ox), f(c.dot[1] + oy)],
      prefix: f(c.prefix + ox),
      lines: c.lines.map((l) => ({ ...l, x: f(l.x + ox), y: f(l.y + oy) })),
      who: c.who.map((l) => ({ ...l, x: f(l.x + ox), y: f(l.y + oy) })),
    })),
  }
}

const f = (n: number) => Math.round(n * 100) / 100
