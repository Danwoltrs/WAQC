'use client'

/**
 * The SCA flavour wheel — root component. Rebuilt 2026-09-02 after Phase 0
 * measured the old version at 31–54% dropped frames. These rules are the
 * reason it is fast; keep them (spec: docs/superpowers/specs/2026-09-02-cva-wheel-rebuild-design.md):
 *
 * 1. Input → camera ref → single rAF → one transform. Handlers only write
 *    `cam.target`. One requestAnimationFrame loop integrates the spring and
 *    writes ONE transform. React re-renders only on a selection change (pick,
 *    family focus, keyboard focus) — never on pointer move, never per frame.
 * 2. Exactly one element transforms: the HTML .wheel-camera div, via CSS. No
 *    ANIMATED transform on any SVG element — the static rotate() on radial
 *    labels is geometry. Since 2026-09-03 there is NO transition inside the svg
 *    at all (the family cross-fade went with the dimming, rule 4).
 * 3. Geometry is computed once at module load (WheelScene, labels, hit index).
 * 4. No filters, ever, inside .wheel-root — and since 2026-09-03 no dimming
 *    either: framing a family leaves the rest of the wheel in full colour with
 *    its labels on, so the scene never re-renders on a drill.
 * 5. Zero text measurement at runtime: labels are measured once per mount.
 * 6. Hit testing is math (hit-test.ts). One listener on the root;
 *    pointer-events: none on every arc and label.
 * 7. The idle wheel burns nothing: the loop stops on settle; will-change is
 *    set only while moving — on the camera. The one permanent layer is the
 *    hover outline (.wheel-hover), and only on devices that hover.
 * 8. Budget enforced: ?debug=1 HUD; scripts/perf re-takes the numbers.
 *
 * Hover is a white stroke at the wedge's normal width — paint only; a width
 * change is SVG geometry and re-laid out the scene on every wedge crossing. The
 * cursor lives on the glass layer, never on the root (it is inherited). Resting
 * a MOUSE on a wedge for 210 ms flies to its family (dwell.ts): one setTimeout
 * that runs only while the pointer actually rests, and after any fly hover stays
 * quiet until the mouse moves on — a fly moves the wheel under a still hand.
 * A mouse move wakes the frame loop only for an edge pan that can move the
 * camera, once the hand has stayed in the band (Daniel 2026-10-06: "mouse
 * circling around makes it very laggy" — the old rules flew the camera seven
 * times in eleven seconds of plain circling and woke the loop on every move).
 *
 * On compact screens the descriptors tray floats over a band at the bottom of
 * the root; the overlay measures it and passes `insetBottom` (on a desktop the
 * descriptors sit beside or below the wheel and the inset is 0 — placement.ts). Framing, clamping and the edge band all
 * work against the region ABOVE that band (camera.ts), so a fly to a bottom
 * family lifts the wheel clear of the tray instead of under it.
 *
 * The thumbstick drives a CURSOR (Daniel 2026-09-09, second phone test: "if I
 * hold it down left, it should keep going down left, the further my thumb is
 * from the center, the faster it goes, going back center slows down"). While
 * the knob is held the loop moves a point over the wheel in the stick's
 * direction at a speed set by its deflection (stick-nav.ts); the wedge under
 * it wears the highlight — the same focus ring the arrow keys move — and every
 * boundary crossed is one haptic tick, the "tac tac tac". The camera scrolls
 * only when the cursor would leave the inner box. Letting the knob go SELECTS
 * what is under the cursor: a wedge of an unframed family frames that FAMILY
 * (the leaf stays highlighted, so the next release picks it); a wedge inside
 * the framed family toggles its pick. A tap on the glass while the knob is
 * held selects the same way. A hold that never moved selects nothing.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { NODES, VIEW, CX, CY, R1, R2, BOX_CAP, cataForPicks, pickKey, type WheelNode } from '@/lib/cva/flavor-wheel-data'
import type { WheelPick } from '@/types/cva'
import {
  restCamera, cameraTransform, screenToWorld, worldToScreen, zoomAt, clampCamera, springStep, isSettled, isZoomedIn, flyToNode,
  edgePanVelocity, pxPerUnit, EDGE_PAN_DELAY_MS, MAX_SCALE_DESKTOP, MAX_SCALE_MOBILE, RUBBER_PX, FLY_FLOOR_MOBILE, REST_SCALE_MOBILE, MIN_SCALE, type Camera, type Viewport,
} from './camera'
import { regionAtScene, nodeAtScene } from './hit-test'
import { planDwell, dwellKeepsCounting, dwellRearmed, type DwellPlan } from './dwell'
import { LABELS, measureLabels, visibleLabelKeys, ringFontSizes, type LabelGeo } from './labels'
import { PALETTE } from './palette'
import { GestureMachine, type GestureAction } from './gestures'
import { WheelScene, wedgeDomId, wedgePathD } from './WheelScene'
import { Thumbstick } from './Thumbstick'
import { moveCursor, wedgeUnder, followPoint, centroidOf } from './stick-nav'
import { DebugHud, pushFrame, type FrameStats } from './DebugHud'
import { hapticTick, hapticSelect, hapticRefuse } from '@/lib/haptics'

export const COMPACT_MQ = '(max-width: 1023px), (pointer: coarse)'
/** The way back's accessible name: what it does, never the bare family name its wedge already carries. */
export const zoomOutLabel = (family: string | null): string => (family ? `Zoom out of ${family}` : 'Zoom out to the whole wheel')
const REDUCED_MQ = '(prefers-reduced-motion: reduce)'
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect
const STICK_KEY = 'waqc.wheel.stick'
const CLICK_SLOP = 6
const FAMILY_NODE = new Map(NODES.filter((n) => n.ring === 1).map((n) => [n.name, n] as const))
const NODE_BY_KEY = new Map(NODES.map((n) => [n.path.join('>'), n] as const))
/** Below this the cursor is taken to have stood still (the rim clamp can leave a rounding crumb). */
const CURSOR_EPS = 1e-6
/** A frame's worth of time for the loop's very first tick, which has no previous timestamp. */
const FIRST_DT = 1 / 60

export interface FlavorWheelProps {
  picks: WheelPick[]
  onToggle: (pick: WheelPick) => void
  /** false while the (kept-mounted) overlay is hidden — resets to rest. */
  active?: boolean
  /** Mobile swipe-down from the top band (spec) — the overlay closes itself. */
  onSwipeClose?: () => void
  /** CSS px at the bottom of the root covered by the descriptors tray; the camera frames and clamps against the region above it. */
  insetBottom?: number
  /**
   * Bumped by the overlay each time a pick is REFUSED at the box cap. The wheel
   * cannot know that itself — the tap reached onToggle and nothing changed — so
   * this is how it pulses the counter and buzzes the phone for a tap that did
   * nothing. Under the old pick cap the same feedback fired on a replace.
   */
  refusals?: number
  /**
   * 'external': the host draws the way back and the box counter itself (the
   * desktop side panel). In a root narrowed by that panel the top corners sit on
   * the wheel once it is zoomed, so the pills would cover leaves there.
   */
  chrome?: 'overlay' | 'external'
  /** Told the framed family and whether the camera is zoomed, on each change (never per frame). */
  onFrameChange?: (frame: { family: string | null; zoomed: boolean }) => void
  /** Bumped by the host's own back button: each bump zooms out once. */
  zoomOutRequests?: number
  /** Translated label set (buildLabels in ./labels); English by default. Keep it stable per language. */
  labels?: readonly LabelGeo[]
  /** false: no thumbstick on a phone, and no toggle for it (guest pages: plain taps only). */
  showStick?: boolean
}

function useMedia(query: string): boolean {
  const [m, setM] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(query)
    const update = () => setM(mq.matches)
    update()
    mq.addEventListener?.('change', update)
    return () => mq.removeEventListener?.('change', update)
  }, [query])
  return m
}

const ringOf = (r: number): number => (r < R1 ? 1 : r < R2 ? 2 : 3)
const raf = (cb: FrameRequestCallback): number =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : (setTimeout(() => cb(performance.now()), 16) as unknown as number)
const caf = (id: number) => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id) }

export const FlavorWheel = memo(function FlavorWheel({ picks, onToggle, active = true, onSwipeClose, insetBottom = 0, refusals = 0, chrome = 'overlay', onFrameChange, zoomOutRequests = 0, labels = LABELS, showStick = true }: FlavorWheelProps) {
  // Read through a ref by the settle pass, so a language never re-creates the frame callbacks.
  const labelsRef = useRef(labels)
  labelsRef.current = labels
  const rootRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const glassRef = useRef<HTMLDivElement>(null)
  const pressRingRef = useRef<HTMLDivElement>(null)
  const cursorRef = useRef<HTMLDivElement>(null)
  const compact = useMedia(COMPACT_MQ)
  const reduced = useMedia(REDUCED_MQ)
  const reducedRef = useRef(reduced); reducedRef.current = reduced
  const maxScale = compact ? MAX_SCALE_MOBILE : MAX_SCALE_DESKTOP
  const maxScaleRef = useRef(maxScale); maxScaleRef.current = maxScale
  // A compact wheel rests zoomed in and floors its flies (Daniel 2026-09-04) —
  // see REST_SCALE_MOBILE / FLY_FLOOR_MOBILE. Desktop keeps resting at 1 with no
  // floor. Mirrored into refs because the rAF closures read them per frame.
  const restScale = compact ? REST_SCALE_MOBILE : MIN_SCALE
  const restScaleRef = useRef(restScale); restScaleRef.current = restScale
  const flyFloorRef = useRef(MIN_SCALE); flyFloorRef.current = compact ? FLY_FLOOR_MOBILE : MIN_SCALE
  const compactRef = useRef(compact); compactRef.current = compact

  // ---- selection-level React state (the only state that re-renders) ----
  const [focusFamily, setFocusFamily] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [stickOn, setStickOn] = useState(true)
  const [pulse, setPulse] = useState(0)
  const focusFamilyRef = useRef(focusFamily); focusFamilyRef.current = focusFamily
  // The highlight (focus ring) is read inside the rAF loop, so it is mirrored
  // into a ref; setFocus keeps the two together.
  const focusKeyRef = useRef<string | null>(focusKey)
  // The ring is drawn on the outline layer, straight into the DOM: as a scene prop it
  // re-rendered all 110 wedges and re-laid out the scene (stroke-width) on every stick
  // tick. React state keeps aria-activedescendant and the keyboard in step.
  const focusPathRef = useRef<SVGPathElement>(null)
  const setFocus = useCallback((key: string | null) => {
    focusKeyRef.current = key; setFocusKey(key)
    const ring = focusPathRef.current
    if (ring) { ring.setAttribute('d', key ? wedgePathD(key) : ''); ring.setAttribute('data-key', key ?? '') }
  }, [])
  const onToggleRef = useRef(onToggle); onToggleRef.current = onToggle
  // handleAction is only reachable through tick's memoized closure (deps
  // [applyTransform, onSettle]) — a fresh onSwipeClose from a later render
  // never replaces the one that closure captured at mount. Mirror it into a
  // ref, like onToggleRef above.
  const onSwipeCloseRef = useRef(onSwipeClose); onSwipeCloseRef.current = onSwipeClose

  // ---- per-frame state, all refs ----
  // useMedia resolves in an effect, so this is built at scale 1 even on a phone;
  // the compact effect below re-seats it once the query answers.
  const cam = useRef<{ current: Camera; target: Camera }>({ current: restCamera(compact), target: restCamera(compact) })
  const vp = useRef<Viewport>({ width: 0, height: 0, insetBottom })
  const els = useRef<Map<string, { wedge: SVGGElement; label: SVGGElement }>>(new Map())
  const pointer = useRef<{ x: number; y: number; inside: boolean; mouse: boolean; downX: number; downY: number; down: boolean }>({ x: 0, y: 0, inside: false, mouse: false, downX: 0, downY: 0, down: false })
  const hoverPathRef = useRef<SVGPathElement>(null)
  const hoverKey = useRef<string | null>(null)
  const stick = useRef({ x: 0, y: 0, m: 0 })
  // One stick hold: `moved` is what makes the release a select. The cursor is
  // a scene point; it starts each hold on the highlighted wedge (else the
  // visible centre) and the loop moves it while the stick is deflected.
  const hold = useRef({ held: false, moved: false })
  const cursor = useRef({ x: CX, y: CY })
  const knobColorRef = useRef('')
  const gestures = useRef(new GestureMachine(() => performance.now()))
  const pressPending = useRef(false)
  const dwell = useRef<{ key: string | null; x: number; y: number; timer: ReturnType<typeof setTimeout> | null }>({ key: null, x: 0, y: 0, timer: null })
  // Where the mouse was when the last fly began; hover stays quiet until it moves on (dwell.ts).
  const dwellSince = useRef<{ x: number; y: number } | null>(null)
  // The edge pan: armed once the mouse has stayed in the band for EDGE_PAN_DELAY_MS.
  const edge = useRef<{ armed: boolean; timer: ReturnType<typeof setTimeout> | null }>({ armed: false, timer: null })
  const loop = useRef<number | null>(null)
  const lastT = useRef(0)
  const lastRing = useRef(0)
  const stats = useRef<FrameStats>({ p95: 0, last: 0, layouts: 0, frames: 0 })
  const ring = useRef<number[]>([])
  const [debug, setDebug] = useState(false)
  const debugRef = useRef(debug); debugRef.current = debug
  useEffect(() => {
    if (typeof window !== 'undefined' && /[?&]debug=1/.test(window.location.search)) setDebug(true)
  }, [])

  const pickedKeys = useMemo(() => new Set(picks.map(pickKey)), [picks])

  // Cap pulse: a pick was refused at the box cap (see `refusals`).
  const prevRefusals = useRef(refusals)
  useEffect(() => {
    if (refusals === prevRefusals.current) return
    prevRefusals.current = refusals
    setPulse((p) => p + 1); hapticRefuse()
  }, [refusals])

  /* ---------- direct-DOM writes ---------- */

  const applyTransform = useCallback(() => {
    if (cameraRef.current) cameraRef.current.style.transform = cameraTransform(cam.current.current, vp.current)
  }, [])

  // Label sizing/visibility can be recomputed for the fly TARGET as soon as a fly starts (so the
  // newly focused family's labels appear immediately, per the spec's "recompute on scale
  // crossings") without also flipping data-zoomed / the knob colour early — those must reflect
  // where the camera actually IS, which only onSettle (called once the camera has arrived) does.
  const applyLabels = useCallback((c: Camera) => {
    const v = vp.current
    const svg = svgRef.current
    if (svg) {
      const fs = ringFontSizes(v, c.scale)
      svg.style.setProperty('--wheel-fs-1', `${fs.r1}px`)
      svg.style.setProperty('--wheel-fs-2', `${fs.r2}px`)
      svg.style.setProperty('--wheel-fs-3', `${fs.r3}px`)
    }
    const visible = visibleLabelKeys(v, c.scale, labelsRef.current)
    for (const [key, e] of els.current) e.label.style.display = visible.has(key) ? '' : 'none'
  }, [])

  const onSettle = useCallback((c: Camera = cam.current.current) => {
    applyLabels(c)
    const isZoomed = isZoomedIn(c.scale, restScaleRef.current)
    if (rootRef.current) rootRef.current.dataset.zoomed = isZoomed ? '1' : '0'
    setZoomed((z) => (z === isZoomed ? z : isZoomed))
    paintKnob((focusKeyRef.current ? NODE_BY_KEY.get(focusKeyRef.current) : null) ?? nodeAtScene(c.x, c.y))
  }, [applyLabels])

  /** The knob wears the colour of the highlighted wedge, else of the family under the centre. */
  function paintKnob(node: WheelNode | null | undefined) {
    knobColorRef.current = node ? PALETTE.get(node.path.join('>'))!.fill : ''
    const knob = rootRef.current?.querySelector<HTMLElement>('.wheel-stick-knob')
    if (knob) knob.style.background = knobColorRef.current || ''
  }

  /** The cursor dot: an HTML overlay element positioned per frame while the knob is held (like the press ring, never the svg). */
  function paintCursor(c: Camera = cam.current.current) {
    const el = cursorRef.current
    if (!el) return
    const p = worldToScreen(cursor.current.x, cursor.current.y, c, vp.current)
    el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`   // left/top re-laid it out every frame
  }

  /**
   * The hover outline lives on its own small composited layer above the scene
   * (.wheel-hover). Marking the wedge itself repainted the whole scene layer on
   * every wedge crossing, and raster could not keep up: circling dropped ~64
   * frames in 9 s even on a Mac GPU, 0 with the outline on its own layer.
   */
  function setHover(key: string | null) {
    hoverKey.current = key
    const path = hoverPathRef.current
    if (!path) return
    path.setAttribute('d', key ? wedgePathD(key) : '')
    path.setAttribute('data-key', key ?? '')
  }

  /* ---------- the loop ---------- */

  const tick = useCallback((t: number) => {
    // The first frame of a run has no previous timestamp. It used to integrate
    // with dt = 0, see no change in the target, and stop — which made every
    // input that relies on the loop to move (the edge pan, the old stick pan)
    // dead unless a fly happened to be in flight. It gets a nominal frame.
    const dt = lastT.current ? Math.min(0.05, Math.max(0, (t - lastT.current) / 1000)) : FIRST_DT
    const frameMs = lastT.current ? t - lastT.current : 0
    lastT.current = t
    const s = cam.current, v = vp.current
    let inputActive = false

    for (const a of gestures.current.tick(t)) handleAction(a)
    if (pressPending.current) inputActive = true

    const before = s.target
    const p = pointer.current
    if (p.inside && p.mouse && edge.current.armed) {
      const ev = edgePanVelocity(p.x, p.y, v, s.target.scale, reducedRef.current)
      if (ev.vx || ev.vy) {
        // edgePanVelocity is already in scene units / s (and already divided by scale)
        s.target = { ...s.target, x: s.target.x + ev.vx * dt, y: s.target.y + ev.vy * dt }
      }
    }
    // The stick moves the cursor (see the header): the wedge under it is the
    // highlight, every boundary crossed is a tick, and the camera follows only
    // when the cursor would leave the inner box. A cursor pinned against the
    // rim moves nothing and does not keep the loop alive.
    const st = stick.current, h = hold.current, c = cursor.current
    let cursorMoved = false
    if (h.held && st.m > 0) {
      const next = moveCursor(c, st, dt)
      if (Math.hypot(next.x - c.x, next.y - c.y) > CURSOR_EPS) {
        cursorMoved = true; h.moved = true
        c.x = next.x; c.y = next.y
        const key = wedgeUnder(c, focusKeyRef.current)
        if (key !== focusKeyRef.current) {
          setFocus(key)
          paintKnob(key ? NODE_BY_KEY.get(key) : null)
          hapticTick()
        }
        s.target = followPoint(c, s.target, v)
      }
    }
    s.target = clampCamera(s.target, v, inputActive ? RUBBER_PX : 0)
    // A velocity that ran straight into the clamp moved nothing — that must
    // NOT keep the loop spinning (a mouse parked in the edge band would burn
    // will-change forever). Only a pending long-press, a cursor that moved, or
    // an actual change in the clamped target counts as input.
    inputActive = pressPending.current || cursorMoved || s.target.x !== before.x || s.target.y !== before.y || s.target.scale !== before.scale
    s.current = reducedRef.current ? { ...s.target } : springStep(s.current, s.target, dt)
    applyTransform()
    if (h.held) paintCursor(s.current)

    const r = ringOf(Math.hypot(s.current.x - CX, s.current.y - CY))
    if (r !== lastRing.current) { if (lastRing.current) hapticTick(); lastRing.current = r }
    if (frameMs && debugRef.current) pushFrame(stats.current, ring.current, frameMs)

    if (isSettled(s.current, s.target) && !inputActive) {
      loop.current = null
      lastT.current = 0
      if (cameraRef.current) cameraRef.current.style.willChange = ''
      onSettle()
      return
    }
    loop.current = raf(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyTransform, onSettle])

  const startLoop = useCallback(() => {
    if (loop.current != null) return
    if (cameraRef.current) cameraRef.current.style.willChange = 'transform'
    lastT.current = 0
    loop.current = raf(tick)
  }, [tick])

  const setTarget = useCallback((next: Camera) => {
    cam.current.target = clampCamera(next, vp.current, RUBBER_PX)
    startLoop()
  }, [startLoop])

  /* ---------- intents ---------- */

  /** A fly moves the wheel under a mouse that may be resting on it: hover waits until that mouse moves on (dwell.ts). */
  const holdHover = useCallback(() => {
    // A dwell already counting was aimed at the wheel as it WAS; whatever moved the camera voids it.
    const d = dwell.current
    if (d.timer != null) clearTimeout(d.timer)
    d.timer = null; d.key = null
    const p = pointer.current
    dwellSince.current = p.inside && p.mouse ? { x: p.x, y: p.y } : null
  }, [])

  const flyTo = useCallback((node: WheelNode) => {
    holdHover()
    setFocusFamily(node.family)
    focusFamilyRef.current = node.family
    setTarget(flyToNode(node, vp.current, maxScaleRef.current, flyFloorRef.current))
  }, [setTarget, holdHover])

  const zoomOut = useCallback(() => {
    holdHover()
    // Leaving a family parks the highlight on that family's own wedge, so the
    // next stick push (or arrow key) starts from somewhere that is still a
    // candidate at rest rather than from a leaf nobody can see.
    if (focusFamilyRef.current && focusKeyRef.current && focusKeyRef.current !== focusFamilyRef.current) setFocus(focusFamilyRef.current)
    setFocusFamily(null)
    focusFamilyRef.current = null
    // The camera is headed for rest: say so now, so the way back disappears when pressed
    // instead of relabelling to "Whole wheel" for the length of the spring. onSettle confirms.
    setZoomed(false)
    setTarget(restCamera(compactRef.current))
  }, [setTarget, setFocus, holdHover])

  /* ---------- desktop hover dwell (dwell.ts): one timer, running only while the mouse rests ---------- */

  const clearDwell = useCallback(() => {
    const d = dwell.current
    if (d.timer != null) clearTimeout(d.timer)
    d.timer = null; d.key = null
  }, [])

  const scheduleDwell = useCallback((plan: DwellPlan | null, x: number, y: number) => {
    const d = dwell.current
    if (!dwellRearmed(dwellSince.current, x, y)) { clearDwell(); return }
    dwellSince.current = null
    if (!plan) { clearDwell(); return }
    if (d.timer != null && dwellKeepsCounting(d.key == null ? null : { key: d.key, x: d.x, y: d.y }, plan.key, x, y)) return
    clearDwell()
    d.key = plan.key; d.x = x; d.y = y
    d.timer = setTimeout(() => {
      d.timer = null; d.key = null
      // flushSync: commit the new frame (and the host panel's relabel) before the camera's
      // first frame paints. A layout change once a fly is moving re-lays out every label
      // on every remaining frame (2026-10-06); a timer's state update would land late.
      flushSync(() => {
        if (!plan.family) { zoomOut(); return }
        const fam = FAMILY_NODE.get(plan.family)
        if (fam) flyTo(fam)
      })
    }, plan.ms)
  }, [clearDwell, flyTo, zoomOut])

  /* ---------- desktop edge pan: engages only for a mouse that stays in the band, and only where there is room ---------- */

  const clearEdge = useCallback(() => {
    const e = edge.current
    if (e.timer != null) clearTimeout(e.timer)
    e.timer = null; e.armed = false
  }, [])

  /**
   * Called per mouse move. It used to start the loop on EVERY move of a zoomed
   * mouse; the loop then found nothing to do and settled in the same frame,
   * running the whole settle pass each time (~360 times in 11 s of circling).
   * Now the loop wakes only when the edge pan would actually move the camera,
   * and only after the mouse has stayed in the band for EDGE_PAN_DELAY_MS.
   */
  const updateEdge = (x: number, y: number) => {
    const e = edge.current
    const t = cam.current.target
    const v = edgePanVelocity(x, y, vp.current, t.scale, reducedRef.current)
    const next = clampCamera({ ...t, x: t.x + v.vx * FIRST_DT, y: t.y + v.vy * FIRST_DT }, vp.current, 0)
    if (next.x === t.x && next.y === t.y) { clearEdge(); return }
    if (e.armed) { startLoop(); return }
    // An edge pan slides the wheel under a still hand, like a fly: hover waits for the hand to move on.
    if (e.timer == null) e.timer = setTimeout(() => { e.timer = null; e.armed = true; holdHover(); startLoop() }, EDGE_PAN_DELAY_MS)
  }

  /** Rules 1–2 of the task header. Shared by pointer, touch, keyboard and assistive tech. */
  const activate = useCallback((node: WheelNode) => {
    if (focusFamilyRef.current === node.family) {
      onToggleRef.current({ path: node.path })
      hapticSelect()
    } else flyTo(node)
  }, [flyTo])

  /**
   * Select whatever is under the stick's cursor. Inside the framed family that
   * toggles the wedge's pick (family wedge included — a family is a valid CATA
   * box); anywhere else it frames the wedge's FAMILY — not the wedge itself,
   * which for a leaf would mean a 3× zoom onto one name with no context — and
   * leaves the highlight where it is, so the next release picks it. False when
   * the cursor is on nothing (the hub).
   */
  const selectAtCursor = useCallback((): boolean => {
    const node = focusKeyRef.current ? NODE_BY_KEY.get(focusKeyRef.current) : null
    if (!node) return false
    if (focusFamilyRef.current === node.family) {
      onToggleRef.current({ path: node.path })
      hapticSelect()
    } else {
      const fam = FAMILY_NODE.get(node.family)
      if (fam) flyTo(fam)
    }
    return true
  }, [flyTo])

  const tapAt = useCallback((px: number, py: number) => {
    const w = screenToWorld(px, py, cam.current.current, vp.current)
    const reg = regionAtScene(w.x, w.y)
    if (reg.kind === 'node') activate(reg.node)
    else if (focusFamilyRef.current || isZoomedIn(cam.current.current.scale, restScaleRef.current)) zoomOut()
  }, [activate, zoomOut])

  const setPressRing = (x: number | null, y: number | null, p: number) => {
    const el = pressRingRef.current
    if (!el) return
    if (x == null || y == null) { el.hidden = true; return }
    el.hidden = false; el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.setProperty('--p', String(p))
  }

  function handleAction(a: GestureAction) {
    const s = cam.current, v = vp.current
    // With the knob held, the other hand's tap or press on the glass is the
    // select button: it takes what is under the cursor, not the wedge under
    // the finger — and the release that follows must not select again.
    if ((a.kind === 'tap' || a.kind === 'long-press') && hold.current.held && focusKeyRef.current) {
      pressPending.current = false; setPressRing(null, null, 0)
      if (selectAtCursor()) { hold.current.moved = false; return }
    }
    switch (a.kind) {
      case 'tap': pressPending.current = false; setPressRing(null, null, 0); tapAt(a.x, a.y); break
      case 'double-tap': pressPending.current = false; setPressRing(null, null, 0); zoomOut(); break
      case 'long-press': {
        pressPending.current = false; setPressRing(null, null, 0); hapticSelect()
        const w = screenToWorld(a.x, a.y, s.current, v)
        const node = nodeAtScene(w.x, w.y)
        if (node) {
          setFocusFamily(node.family); focusFamilyRef.current = node.family
          setTarget(flyToNode(node, v, maxScaleRef.current, flyFloorRef.current))
          if (node.ring === 3) setHover(node.path.join('>'))
        } else zoomOut()
        break
      }
      case 'press-progress': pressPending.current = true; setPressRing(a.x, a.y, a.p); startLoop(); break
      case 'press-cancel': pressPending.current = false; setPressRing(null, null, 0); break
      case 'pinch': setTarget(zoomAt(s.target, v, a.cx, a.cy, a.factor, maxScaleRef.current)); break
      case 'pan': {
        const k = pxPerUnit(v) * s.target.scale
        setTarget({ ...s.target, x: s.target.x - a.dx / k, y: s.target.y - a.dy / k })
        break
      }
      case 'swipe-down': onSwipeCloseRef.current?.(); break
    }
  }

  /* ---------- layout (once per resize) ---------- */

  /**
   * Snap the camera to where this screen class rests (1× desktop, 1.7× compact),
   * once per class. A phone learns it is compact before it has measured itself
   * (fonts.ready delays the first measure), so whichever of the two comes last
   * does the seating — before 2026-10-06 nothing retried, and a phone rested at 1×
   * unless a later tray-band change happened to spring it to 1.7×.
   */
  const seatedFor = useRef<boolean | null>(null)
  const seatRest = useCallback((): boolean => {
    if (focusFamilyRef.current || !vp.current.width || !vp.current.height) return false
    seatedFor.current = compactRef.current
    const rest = clampCamera(restCamera(compactRef.current), vp.current, 0)
    if (isSettled(cam.current.current, rest)) return false
    cam.current = { current: rest, target: rest }
    return true
  }, [])

  const measure = useCallback(() => {
    const root = rootRef.current
    if (!root) return
    const w = root.clientWidth || root.getBoundingClientRect().width
    const h = root.clientHeight || root.getBoundingClientRect().height
    if (!w || !h) return   // kept-mounted overlay is display:none — ResizeObserver reports 0×0
    vp.current = { ...vp.current, width: w, height: h }
    root.style.setProperty('--wheel-size', `${Math.min(w, h)}px`)
    cam.current.target = clampCamera(cam.current.target, vp.current, 0)
    cam.current.current = clampCamera(cam.current.current, vp.current, 0)
    if (seatedFor.current !== compactRef.current) seatRest()
    applyTransform()
    onSettle()
  }, [applyTransform, onSettle, seatRest])

  useEffect(() => {
    // element map, once
    const svg = svgRef.current
    if (svg) {
      const map = new Map<string, { wedge: SVGGElement; label: SVGGElement }>()
      svg.querySelectorAll<SVGGElement>('.wheel-wedge[data-key]').forEach((w) => map.set(w.dataset.key!, { wedge: w, label: w as SVGGElement }))
      svg.querySelectorAll<SVGGElement>('.wheel-lw[data-key]').forEach((l) => { const e = map.get(l.dataset.key!); if (e) e.label = l })
      els.current = map
    }
    const done = () => { measureLabels(undefined, labelsRef.current); measure() }
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) (document as any).fonts.ready.then(done, done)
    else done()
    const root = rootRef.current
    if (!root || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure())
    ro.observe(root)
    return () => ro.disconnect()
  }, [measure])

  // A new language: measure its label lines and re-run the label pass where the camera is.
  const firstLabels = useRef(labels)
  useEffect(() => {
    if (labels === firstLabels.current) return
    measureLabels(undefined, labels)
    applyLabels(cam.current.current)
  }, [labels, applyLabels])

  // A focus change is the moment a fly starts, so re-run the label pass against the fly
  // TARGET: the labels that the new scale reveals appear as the camera sets off rather than
  // popping in on settle ("recompute on scale crossings"). Only the label pass — data-zoomed
  // and the knob colour must track where the camera IS, so they stay in onSettle.
  useEffect(() => { applyLabels(cam.current.target) }, [focusFamily, applyLabels])

  useEffect(() => {
    try { setStickOn(localStorage.getItem(STICK_KEY) !== 'off') } catch { /* keep default */ }
  }, [])

  // The tray band changed (chips, the toast, the phone tray toggling): re-clamp against the
  // new visible region. Rest re-derives from the wheel centre so a phone wheel re-centres in
  // the clear area whether the band grew or shrank; a zoomed camera moves only if the new
  // bound demands it (the fly that framed it already used the band at the time).
  // The wheel's resting scale depends on the viewport class, which useMedia only
  // answers after the first paint — so a phone wheel is built at 1x and re-seated
  // here. SNAP rather than spring: this fires at open, and animating 1 -> 1.7
  // would read as a deliberate zoom the cupper did not ask for. A framed wheel is
  // left alone; its fly already used the right scale and the cupper is mid-task.
  useEffect(() => {
    if (seatRest()) { applyTransform(); onSettle() }
  }, [compact, seatRest, applyTransform, onSettle])

  useEffect(() => {
    vp.current = { ...vp.current, insetBottom }
    if (!vp.current.width || !vp.current.height) return
    const t = cam.current.target
    const next = clampCamera(isZoomedIn(t.scale, restScaleRef.current) ? t : restCamera(compactRef.current), vp.current, 0)
    if (next.x !== t.x || next.y !== t.y) { cam.current.target = next; startLoop() }
  }, [insetBottom, startLoop])

  useEffect(() => {
    if (active) return
    setFocusFamily(null); focusFamilyRef.current = null; setFocus(null)
    clearDwell(); dwellSince.current = null; clearEdge()
    if (loop.current != null) { caf(loop.current); loop.current = null }
    if (cameraRef.current) cameraRef.current.style.willChange = ''
    const rest = clampCamera(restCamera(compactRef.current), vp.current, 0)
    cam.current = { current: rest, target: rest }
    gestures.current.reset()
    pressPending.current = false; setPressRing(null, null, 0)
    stick.current = { x: 0, y: 0, m: 0 }
    hold.current = { held: false, moved: false }
    if (cursorRef.current) cursorRef.current.hidden = true
    if (rootRef.current) rootRef.current.dataset.stick = '0'
    pointer.current = { ...pointer.current, inside: false, down: false }
    applyTransform(); onSettle()
  }, [active, applyTransform, onSettle, clearDwell, clearEdge, setFocus])

  /* ---------- the stick (see the header: a cursor, release selects) ---------- */

  const onStickVector = useCallback((v: { x: number; y: number; m: number }) => {
    stick.current = v
    if (v.m > 0) startLoop()
  }, [startLoop])
  const onStickGrab = useCallback(() => {
    const h = hold.current
    h.held = true; h.moved = false
    // The cursor starts on the highlighted wedge, else at the visible centre.
    const node = focusKeyRef.current ? NODE_BY_KEY.get(focusKeyRef.current) : null
    const start = node ? centroidOf(node) : { x: cam.current.current.x, y: cam.current.current.y }
    cursor.current = { x: start.x, y: start.y }
    if (cursorRef.current) cursorRef.current.hidden = false
    // While the knob is held the outline layer is its own layer: each tick repaints one path, not the scene.
    if (rootRef.current) rootRef.current.dataset.stick = '1'
    paintCursor()
  }, [])
  const onStickRelease = useCallback(() => {
    const h = hold.current
    h.held = false
    stick.current = { x: 0, y: 0, m: 0 }
    if (cursorRef.current) cursorRef.current.hidden = true
    if (rootRef.current) rootRef.current.dataset.stick = '0'
    if (!h.moved) return
    h.moved = false
    selectAtCursor()
  }, [selectAtCursor])

  useEffect(() => () => { if (loop.current != null) caf(loop.current); clearDwell(); clearEdge() }, [clearDwell, clearEdge])

  // The host's chrome (chrome='external') follows the frame and can ask for a zoom-out.
  // A LAYOUT effect on purpose: the host re-renders its panel before the first frame
  // of the fly is painted. Measured 2026-10-06: any layout change made once the
  // camera is already moving (a plain useEffect lands one frame late) makes Blink
  // re-lay out all ~110 SVG labels on EVERY remaining frame of that fly — 29
  // layouts of ~10 ms each at 4× CPU instead of 2.
  const onFrameRef = useRef(onFrameChange); onFrameRef.current = onFrameChange
  useIsoLayoutEffect(() => { onFrameRef.current?.({ family: focusFamily, zoomed }) }, [focusFamily, zoomed])
  // A layout effect for the same reason as above; the host's button then unmounts, so focus moves to the wheel.
  const prevZoomOutRequests = useRef(zoomOutRequests)
  useIsoLayoutEffect(() => {
    if (zoomOutRequests === prevZoomOutRequests.current) return
    prevZoomOutRequests.current = zoomOutRequests
    zoomOut()
    rootRef.current?.focus({ preventScroll: true })
  }, [zoomOutRequests, zoomOut])

  // Esc: consumed only while something is focused/zoomed, so the overlay's own Esc-to-close still works at rest.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (focusFamilyRef.current || isZoomedIn(cam.current.current.scale, restScaleRef.current)) { e.preventDefault(); zoomOut() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [zoomOut])

  // Wheel must be non-passive to preventDefault page scroll.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      holdHover()   // the wheel slides under a still pointer: no pending or new dwell may fire on it
      const r = root.getBoundingClientRect()   // wheel events are rare (not per frame); keep it simple
      const px = e.clientX - r.left, py = e.clientY - r.top
      const s = cam.current
      if (!e.ctrlKey && e.deltaX !== 0) {
        const k = pxPerUnit(vp.current) * s.target.scale
        setTarget({ ...s.target, x: s.target.x + e.deltaX / k, y: s.target.y + e.deltaY / k })
        return
      }
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025))
      setTarget(zoomAt(s.target, vp.current, px, py, factor, maxScaleRef.current))
    }
    root.addEventListener('wheel', onWheel, { passive: false })
    return () => root.removeEventListener('wheel', onWheel)
  }, [setTarget, holdHover])

  /* ---------- the single root listener ---------- */

  const localXY = (e: React.PointerEvent) => {
    const r = rootRef.current!.getBoundingClientRect()   // NOT per frame: pointer events only
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  // Overlay controls (back pill, counter, stick toggle, thumbstick, debug HUD) live INSIDE .wheel-root so they can
  // sit above the camera, but they are real interactive DOM (buttons, the stick) — the wheel's own
  // hit-test/hover/gesture handling must never fire for pointer events that originate there.
  const inOverlay = (e: React.PointerEvent): boolean => !!(e.target as Element).closest?.('.wheel-overlay')
  // Note: getBoundingClientRect here runs per pointer EVENT, outside the animation frame, on a
  // root that never changes layout during motion — Chrome serves it from the clean layout tree.
  // The Phase 0 forced layouts came from reading the TRANSFORMING svg during a transition.

  const onPointerDown = (e: React.PointerEvent) => {
    clearDwell()   // a press is a deliberate intent; whatever the hover was counting toward is void
    if (inOverlay(e)) return
    const { x, y } = localXY(e)
    rootRef.current?.focus({ preventScroll: true })
    if (e.pointerType === 'touch') {
      for (const a of gestures.current.feed({ type: 'down', id: e.pointerId, x, y, t: performance.now() })) handleAction(a)
      startLoop()
      return
    }
    pointer.current = { ...pointer.current, downX: x, downY: y, down: true, mouse: true }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (inOverlay(e)) { clearDwell(); clearEdge(); return }   // parked on a button: nothing may fly or pan underneath it
    const { x, y } = localXY(e)
    if (e.pointerType === 'touch') {
      for (const a of gestures.current.feed({ type: 'move', id: e.pointerId, x, y, t: performance.now() })) handleAction(a)
      return
    }
    const p = pointer.current
    p.x = x; p.y = y; p.inside = true; p.mouse = true
    // hover: direct DOM only
    const w = screenToWorld(x, y, cam.current.current, vp.current)
    const reg = regionAtScene(w.x, w.y)
    const node = reg.kind === 'node' ? reg.node : null
    const key = node ? node.path.join('>') : null
    if (key !== hoverKey.current) {
      setHover(key)
      // On the glass, not the root: cursor is inherited, so writing it on the root
      // restyled every node of the wheel on each wedge crossing.
      const glass = glassRef.current, cursorStyle = node && node.family === focusFamilyRef.current ? 'pointer' : ''
      if (glass && glass.style.cursor !== cursorStyle) glass.style.cursor = cursorStyle
    }
    updateEdge(x, y)
    // A hand parked in the edge band is panning, not choosing: the wheel slides under it.
    if (edge.current.armed) holdHover()
    else scheduleDwell(planDwell(focusFamilyRef.current, reg), x, y)
  }
  const onPointerUp = (e: React.PointerEvent) => {
    if (inOverlay(e)) return
    const { x, y } = localXY(e)
    if (e.pointerType === 'touch') {
      const actions = gestures.current.feed({ type: 'up', id: e.pointerId, x, y, t: performance.now() })
      for (const a of actions) handleAction(a)
      // A clean tap (no move, released before the long-press threshold) only ever emits 'tap':
      // nothing else tells the press ring / pressPending to clear, so without this the rAF loop
      // would spin forever (inputActive stays true, isSettled never wins) — 'long-press' already
      // clears both itself.
      if (!actions.some((a) => a.kind === 'long-press')) { pressPending.current = false; setPressRing(null, null, 0) }
      return
    }
    const p = pointer.current
    if (p.down && Math.hypot(x - p.downX, y - p.downY) <= CLICK_SLOP) tapAt(x, y)
    p.down = false
  }
  const onPointerCancel = (e: React.PointerEvent) => {
    if (inOverlay(e)) return
    if (e.pointerType === 'touch') {
      const actions = gestures.current.feed({ type: 'cancel', id: e.pointerId, x: 0, y: 0, t: performance.now() })
      for (const a of actions) handleAction(a)
      if (!actions.some((a) => a.kind === 'long-press')) { pressPending.current = false; setPressRing(null, null, 0) }
    }
    pointer.current.down = false
  }
  const onPointerLeave = () => {
    clearDwell(); dwellSince.current = null; clearEdge()
    pointer.current.inside = false; pointer.current.down = false
    setHover(null)
  }

  /* ---------- keyboard ---------- */

  const onKeyDown = (e: React.KeyboardEvent) => {
    const cur = focusKey ? NODES.find((n) => n.path.join('>') === focusKey) ?? null : null
    const sameRing = (n: WheelNode) => (n.ring === 2.5 ? 2 : n.ring) === (cur ? (cur.ring === 2.5 ? 2 : cur.ring) : 1)
    const ringNodes = NODES.filter(sameRing).sort((a, b) => a.a0 - b.a0)
    const idx = cur ? ringNodes.findIndex((n) => n === cur) : -1
    const midOf = (n: WheelNode) => (n.a0 + n.a1) / 2
    const nearestInRing = (ring: number) => {
      const cands = NODES.filter((n) => (n.ring === 2.5 ? 2 : n.ring) === ring || (ring === 3 && n.ring === 2.5))
      const m = cur ? midOf(cur) : -Math.PI / 2
      return cands.reduce((best, n) => (Math.abs(midOf(n) - m) < Math.abs(midOf(best) - m) ? n : best), cands[0])
    }
    let next: WheelNode | null = null
    switch (e.key) {
      case 'ArrowRight': next = ringNodes[(idx + 1 + ringNodes.length) % ringNodes.length]; break
      case 'ArrowLeft': next = ringNodes[(idx - 1 + ringNodes.length) % ringNodes.length]; break
      case 'ArrowUp': next = cur ? nearestInRing(Math.max(1, (cur.ring === 2.5 ? 2 : cur.ring) - 1)) : ringNodes[0]; break
      case 'ArrowDown': next = cur ? nearestInRing(Math.min(3, (cur.ring === 2.5 ? 2 : cur.ring) + 1)) : ringNodes[0]; break
      case 'Enter': case ' ': if (cur) { e.preventDefault(); activate(cur) } return
      default: return
    }
    e.preventDefault()
    if (next) setFocus(next.path.join('>'))
  }

  const toggleStick = () => {
    setStickOn((on) => { const v = !on; try { localStorage.setItem(STICK_KEY, v ? 'on' : 'off') } catch { /* ignore */ } return v })
  }

  // The counter is the FORM's count (SCA-103 §6.3.1 caps boxes), not the wheel's.
  const boxCount = useMemo(() => cataForPicks(picks).boxes.length, [picks])
  const backLabel = focusFamily ?? 'Whole wheel'

  return (
    <div
      ref={rootRef}
      className="wheel-root"
      data-testid="flavor-wheel-stage"
      data-focus={focusFamily ?? ''}
      data-zoomed={zoomed ? '1' : '0'}
      data-inset={insetBottom}
      tabIndex={0}
      role="application"
      aria-label="Flavour wheel. Arrow keys move, Enter picks, Escape zooms out."
      aria-activedescendant={focusKey ? wedgeDomId(focusKey) : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
      onKeyDown={onKeyDown}
    >
      <div ref={cameraRef} className="wheel-camera">
        <WheelScene
          svgRef={svgRef}
          pickedKeys={pickedKeys}
          onActivate={activate}
          labels={labels}
        />
        <svg className="wheel-hover" viewBox={`0 0 ${VIEW} ${VIEW}`} aria-hidden>
          <path ref={focusPathRef} className="wheel-focus-path" d="" data-key="" />
          <path ref={hoverPathRef} className="wheel-hover-path" d="" data-key="" />
        </svg>
      </div>
      {/* The hit surface: every pointer event over the wheel lands here and bubbles to the root's
          one listener; it carries the cursor so a cursor change restyles one element, not the scene. */}
      <div ref={glassRef} className="wheel-glass" aria-hidden />

      <div className="wheel-overlay">
        {/* One way back, in the corner. The old "centre · zoom out" pill sat at the middle of the
            root, which after a fly to a bottom family is exactly where its leaves are (Daniel
            2026-10-06: "when we mouse over the lower part of the wheel, we cant see the buttons"). */}
        {chrome === 'overlay' && (focusFamily || zoomed) && (
          <button type="button" className="wheel-back" onClick={() => { zoomOut(); rootRef.current?.focus({ preventScroll: true }) }} aria-label={zoomOutLabel(focusFamily)}>
            <span aria-hidden>←</span> {backLabel}
          </button>
        )}
        {chrome === 'overlay' && (
          <div className="wheel-counter" data-pulse={pulse ? '1' : '0'} key={pulse} aria-live="polite">
            Boxes {boxCount}/{BOX_CAP}
          </div>
        )}
        <div ref={pressRingRef} className="wheel-press-ring" hidden aria-hidden />
        <div ref={cursorRef} className="wheel-cursor" hidden aria-hidden />
        {compact && showStick && (
          // Under the counter, out of the descriptors tray's band (it used to sit
          // inside the collapsed tray's row and paint over the open one).
          <button type="button" className="wheel-back wheel-stick-toggle" style={{ top: 48, left: 'auto', right: 12 }} onClick={toggleStick} aria-pressed={stickOn}>
            {stickOn ? 'Hide stick' : 'Show stick'}
          </button>
        )}
        {compact && showStick && stickOn && (
          <Thumbstick onVector={onStickVector} onGrab={onStickGrab} onRelease={onStickRelease} knobColorRef={knobColorRef} />
        )}
        {debug && <DebugHud statsRef={stats} />}
      </div>
    </div>
  )
})
