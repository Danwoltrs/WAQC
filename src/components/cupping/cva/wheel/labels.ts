// Label geometry (computed once), one-time text measurement, and the two
// rules the frame loop applies only on settle: which labels are visible and
// how big each ring's text is. Nothing here touches the DOM per frame.
import { NODES, CX, CY, R0, R1, R2, type WheelNode } from '@/lib/cva/flavor-wheel-data'
import { PALETTE } from './palette'
import { pxPerUnit, type Viewport } from './camera'

export const MIN_LABEL_PX = 11
export const MAX_LABEL_PX = 15
export const MIN_ARC_PX = 14

const CJK = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/
/** Kana that may not open a line (long vowel, small kana, middle dot). */
const NO_LINE_START = /[ーッャュョァィゥェォっゃゅょぁぃぅぇぉ・、。]/
/** Character count with CJK counted double: a CJK glyph is about two Latin letters wide. */
const cells = (s: string): number => [...s].reduce((n, ch) => n + (CJK.test(ch) ? 2 : 1), 0)

export function splitLabel(str: string, maxChars: number): string[] {
  if (cells(str) <= maxChars) return [str]
  const slash = str.indexOf('/')
  if (slash > 0 && slash < str.length - 1) return [str.slice(0, slash + 1), str.slice(slash + 1)]
  let sp = -1
  for (let i = 0; i < str.length; i++)
    if (str[i] === ' ' && (sp === -1 || Math.abs(i - str.length / 2) < Math.abs(sp - str.length / 2))) sp = i
  if (sp > 0) return [str.slice(0, sp), str.slice(sp + 1)]
  // CJK has no spaces to break at: split at the middle, never before a mark
  // that cannot open a line. Latin words are left whole.
  const chars = [...str]
  if (!chars.some((ch) => CJK.test(ch)) || chars.length < 4) return [str]
  let at = Math.ceil(chars.length / 2)
  while (at < chars.length - 1 && NO_LINE_START.test(chars[at])) at++
  return [chars.slice(0, at).join(''), chars.slice(at).join('')]
}

/**
 * Every label is radial — it reads outward along its wedge's radius, on one or
 * two lines. Two families (Green/Vegetative, Sour/Fermented) used to curve along
 * the family ring on a textPath instead, and that is exactly why neither ever
 * appeared: at the family radius their arc is 46 px on a phone while the names
 * need 97 and 85 px, so no zoom revealed them. Split at the slash and measured
 * against the ring DEPTH they fit at 1.66× and 1.52× (Daniel 2026-09-04).
 */
export type LabelGeo = { kind: 'radial'; x: number; y: number; deg: number; anchor: 'start' | 'end'; base: number; weight: number; fill: string; lines: string[] }

function labelGeoFor(nd: WheelNode, name: string): LabelGeo {
  const mid = (nd.a0 + nd.a1) / 2
  const fill = PALETTE.get(nd.path.join('>'))!.label
  const conf =
    nd.ring === 1 ? { r: R0 + 8, base: 7, weight: 800, max: 10, text: name.toUpperCase() }
    : nd.ring === 2 ? { r: R1 + 6, base: 5.6, weight: 700, max: 11, text: name }
    : nd.ring === 2.5 ? { r: R1 + 6, base: 5.6, weight: 700, max: 22, text: name }
    : { r: R2 + 4, base: 4.9, weight: 600, max: 22, text: name }
  let deg = (mid * 180) / Math.PI
  let anchor: 'start' | 'end' = 'start'
  if (deg > 90 && deg < 270) { deg += 180; anchor = 'end' }
  return { kind: 'radial', x: CX + Math.cos(mid) * conf.r, y: CY + Math.sin(mid) * conf.r, deg, anchor, base: conf.base, weight: conf.weight, fill, lines: splitLabel(conf.text, conf.max) }
}

export const LABELS: readonly LabelGeo[] = NODES.map((nd) => labelGeoFor(nd, nd.name))

/**
 * The same geometry with every name passed through `translate` (the guest
 * calibration pages show the wheel in the cupper's language). Build it once
 * per language and keep it: the wheel treats it as static scene data.
 */
export function buildLabels(translate: (name: string) => string): readonly LabelGeo[] {
  return NODES.map((nd) => labelGeoFor(nd, translate(nd.name) || nd.name))
}

/* ---------- measurement, once ---------- */

/** Width in px of each label line at 10 px, keyed by the line text. Filled by measureLabels. */
export const LABEL_WIDTHS = new Map<string, number>()

/** 0.55 em per Latin character at 10 px; a full em for CJK and other wide characters. */
export const estimateWidth = (text: string): number =>
  [...text].reduce((w, ch) => w + (CJK.test(ch) ? 10 : 5.5), 0)

/** Measure every label line once with a 2D canvas; a jsdom/no-canvas environment leaves the map empty. */
export function measureLabels(font = '600 10px Inter, system-ui, sans-serif', labels: readonly LabelGeo[] = LABELS): Map<string, number> {
  if (labels.every((l) => l.lines.every((t) => LABEL_WIDTHS.has(t)))) return LABEL_WIDTHS
  try {
    const ctx = document.createElement('canvas').getContext('2d')
    if (!ctx) return LABEL_WIDTHS
    ctx.font = font
    for (const l of labels) for (const t of l.lines) if (!LABEL_WIDTHS.has(t)) LABEL_WIDTHS.set(t, ctx.measureText(t).width)
  } catch { /* measurement is an optimisation, never a failure */ }
  return LABEL_WIDTHS
}
const widthAt10 = (t: string) => LABEL_WIDTHS.get(t) ?? estimateWidth(t)

/* ---------- rules applied on settle ---------- */

export const arcLengthPx = (node: WheelNode, vp: Viewport, scale: number): number =>
  (node.a1 - node.a0) * ((node.r0 + node.r1) / 2) * pxPerUnit(vp) * scale

/**
 * On-screen size of a label whose base is `base` scene units at `k` px per unit
 * (`k` already includes the zoom): its natural size, never below 11 px, capped
 * at 15 px × zoom. The cap is a REST rule — applied at rest and then scaled —
 * so zooming grows a label with its wedge instead of holding it at 15 px while
 * everything around it grows (Daniel 2026-09-03: "font doesn't need to reduce
 * size when zooming in"). The floor is what keeps a phone's rest labels legible;
 * a floored label holds its 11 px until its natural size catches up.
 */
export const labelPx = (base: number, k: number, scale: number): number =>
  Math.max(MIN_LABEL_PX, Math.min(MAX_LABEL_PX * scale, base * k))

/** Scene-unit font size per ring at this camera (see labelPx). */
export function ringFontSizes(vp: Viewport, scale: number): { r1: number; r2: number; r3: number } {
  const k = pxPerUnit(vp) * scale
  return { r1: labelPx(7, k, scale) / k, r2: labelPx(5.6, k, scale) / k, r3: labelPx(4.9, k, scale) / k }
}

/** Does the label fit its wedge at this camera? Its widest line must fit the ring's depth. */
export function labelFits(node: WheelNode, vp: Viewport, scale: number, labels: readonly LabelGeo[] = LABELS): boolean {
  const k = pxPerUnit(vp) * scale
  const geo = labels[NODES.indexOf(node)]
  const px = labelPx(geo.base, k, scale)
  const widest = Math.max(...geo.lines.map(widthAt10)) * (px / 10)
  return widest <= (node.r1 - node.r0) * k - 10
}

/**
 * Which labels render — geometry alone. A label needs ≥ 14 screen px of arc and
 * must fit its wedge. Everything else is display:none, not opacity 0, which
 * still costs layout and paint. Framing a family no longer hides the other
 * families' labels (Daniel 2026-09-03), so zooming only ever ADDS labels.
 */
export function visibleLabelKeys(vp: Viewport, scale: number, labels: readonly LabelGeo[] = LABELS): Set<string> {
  const out = new Set<string>()
  for (const n of NODES) {
    if (arcLengthPx(n, vp, scale) < MIN_ARC_PX) continue
    if (!labelFits(n, vp, scale, labels)) continue
    out.add(n.path.join('>'))
  }
  return out
}
