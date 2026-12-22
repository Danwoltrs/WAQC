'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createEmptyAssessment, normalizeAssessment, type CvaAssessment, type CvaCups, CvaDescribe, type CvaSectionScore } from '@/types/cva'
import { computeAssessmentScore, type LiveScore } from '@/lib/cva/scoring'
import type { CvaSectionKey } from '@/lib/cva/sections'
import type { ScoreLock } from '@/lib/cupping/score-lock'

export interface CvaSampleMeta {
  id: string
  /**
   * What this lot is called — the exporter's sample number for a PSS, the
   * container for an SS. Never the internal SAN- lab number; the API resolves
   * it so the journey has no way to render one.
   */
  reference: string
  /** The lot's other identifier: an SS carries its ICO beside its container. */
  reference_secondary?: string | null
  /** URL-safe form of `reference`, for the address bar. */
  reference_slug: string
  status?: string | null
  /** Wolthers/contract pass mark (quality_templates.cva_min_score); null = unset. */
  min_score: number | null
  requires_descriptors: boolean
  /** The cup verdict recorded at Certify (quality_assessments.cva_passed); null = not judged yet. */
  cup_passed?: boolean | null
  /** True until green-bean grading is saved for the lot — the certificate waits on it. */
  grading_pending?: boolean
  /** Whether the save route would refuse this lot, and why. */
  score_lock?: ScoreLock | null
}

const empty = createEmptyAssessment()

/**
 * Holds the state for a whole CVA session — one assessment per sample and ONE journey
 * step for the whole table (step-major, SCA-102 §7: "step 1 is done for all the coffees
 * on the table, next step 2" — the section is the page, the lot strip switches lots within it),
 * tabbable like the commodity screen. Edits to the active sample autosave (debounced,
 * serialized per sample so concurrent PUTs can't race a duplicate cupping_scores row).
 */
export function useCvaSession(sessionId: string, opts?: { initialLotId?: string | null }) {
  const [samples, setSamples] = useState<CvaSampleMeta[]>([])
  const [assessments, setAssessments] = useState<Record<string, CvaAssessment>>({})
  const [step, setStepState] = useState(0)
  const [activeId, setActiveId] = useState<string>('')
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  /** Whether this viewer may certify this session — a UI affordance only; the
   *  finalize route enforces the same rule independently server-side. */
  const [canFinalize, setCanFinalize] = useState(false)
  /** The session's actual database id. The `sessionId` argument above is
   *  whatever the address bar carries, which is usually a slug of the lot's
   *  own reference (CvaJourney cosmetically rewrites the URL to one) rather
   *  than the raw UUID — the [id] API route resolves either, but the finalize
   *  route takes session_id literally with no slug resolution. Callers that
   *  POST to finalize must use this resolved value. Null until the initial
   *  hydrate completes. */
  const [resolvedSessionId, setResolvedSessionId] = useState<string | null>(null)

  const latest = useRef<Record<string, CvaAssessment>>({})
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const inFlight = useRef<Set<string>>(new Set())
  const queued = useRef<Set<string>>(new Set())
  const mounted = useRef(true)
  /** Locks learned from a 423; the roster's own score_lock covers the rest. */
  const [refused, setRefused] = useState<Record<string, ScoreLock>>({})
  const refusedRef = useRef<Record<string, ScoreLock>>({})
  const samplesRef = useRef<CvaSampleMeta[]>([])
  const activeRef = useRef('')

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // Initial hydrate: roster + each sample's saved assessment.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/cupping/cva/${sessionId}`)
        const data = await res.json()
        if (cancelled) return
        const roster: CvaSampleMeta[] = data.samples ?? []
        const raw: Record<string, CvaAssessment> = data.assessments ?? {}
        const loaded: Record<string, CvaAssessment> = Object.fromEntries(
          Object.entries(raw).map(([id, a]) => [id, normalizeAssessment(a)]),
        )
        setSamples(roster)
        samplesRef.current = roster
        setAssessments(loaded)
        setCanFinalize(data.can_finalize ?? false)
        setResolvedSessionId(data.session_id ?? null)
        latest.current = loaded
        const wanted = opts?.initialLotId
        const first = (wanted && roster.some((r) => r.id === wanted) ? wanted : roster[0]?.id) ?? ''
        setActiveId(first)
        activeRef.current = first
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => { cancelled = true }
  }, [sessionId])

  // Serialized per-sample PUT. Always sends latest.current[sampleId].
  const persist = useCallback(async (sampleId: string) => {
    if (!sampleId || !latest.current[sampleId]) return
    if (inFlight.current.has(sampleId)) { queued.current.add(sampleId); return }
    inFlight.current.add(sampleId)
    if (mounted.current) setSaving(true)
    try {
      const res = await fetch(`/api/cupping/cva/${sessionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sample_id: sampleId, assessment: latest.current[sampleId] }),
      })
      if (res.ok && mounted.current) setSavedAt(Date.now())
      if (res.status === 423) {
        const body = await res.json().catch(() => null)
        const message = typeof body?.error === 'string' ? body.error : null
        refusedRef.current = { ...refusedRef.current, [sampleId]: { locked: true, message } }
        if (mounted.current) setRefused(refusedRef.current)
      }
    } finally {
      inFlight.current.delete(sampleId)
      if (mounted.current) setSaving(inFlight.current.size > 0)
      if (queued.current.has(sampleId)) { queued.current.delete(sampleId); void persist(sampleId) }
    }
  }, [sessionId])

  const flushAll = useCallback(() => {
    for (const [sid, t] of timers.current) { clearTimeout(t); void persist(sid) }
    timers.current.clear()
  }, [persist])

  /** The server's lock for a lot, or the one a 423 taught us; null when open. */
  const lockOf = useCallback((id: string): ScoreLock | null => {
    const own = refused[id] ?? samplesRef.current.find((s) => s.id === id)?.score_lock
    return own?.locked ? own : null
  }, [refused, samples])

  const update = useCallback((sampleId: string, mutator: (draft: CvaAssessment) => CvaAssessment) => {
    // A locked lot takes no edits: nothing to save, and the server would refuse it.
    if (refusedRef.current[sampleId]?.locked || samplesRef.current.find((s) => s.id === sampleId)?.score_lock?.locked) return
    setAssessments((prev) => {
      const nextA = mutator(prev[sampleId] ?? createEmptyAssessment())
      const next = { ...prev, [sampleId]: nextA }
      latest.current = next
      const t = timers.current.get(sampleId)
      if (t) clearTimeout(t)
      timers.current.set(sampleId, setTimeout(() => void persist(sampleId), 700))
      return next
    })
  }, [persist])

  // Flush pending saves on unmount.
  useEffect(() => () => { flushAll() }, [flushAll])

  const setActive = useCallback((id: string) => {
    flushAll()              // commit any pending edit before leaving the tab
    activeRef.current = id
    setActiveId(id)
  }, [flushAll])

  // Table-wide on purpose: switching lots keeps the step (locked decision 2).
  const setStep = useCallback((n: number) => { setStepState(n) }, [])

  const setSectionValue = useCallback((key: CvaSectionKey, patch: Partial<CvaSectionScore>) => {
    const id = activeRef.current
    if (!id) return
    update(id, (d) => ({ ...d, sections: { ...d.sections, [key]: { ...d.sections[key], ...patch } } }))
  }, [update])

  const setRoast = useCallback((patch: Partial<CvaAssessment['roast']>) => {
    const id = activeRef.current
    if (!id) return
    update(id, (d) => ({ ...d, roast: { ...d.roast, ...patch } }))
  }, [update])

  const setDescribe = useCallback((mutator: (d: CvaDescribe) => CvaDescribe) => {
    const id = activeRef.current
    if (!id) return
    update(id, (a) => ({ ...a, describe: mutator(a.describe) }))
  }, [update])

  // The PUT route derives u/d from cups on the way in; this is the only writer.
  const setCups = useCallback((cups: CvaCups) => {
    const id = activeRef.current
    if (!id) return
    update(id, (a) => ({ ...a, cups }))
  }, [update])

  const scoreOf = useCallback((id: string): LiveScore => {
    return computeAssessmentScore(assessments[id] ?? empty)
  }, [assessments])

  const assessment = assessments[activeId] ?? empty

  return {
    samples,
    ready,
    activeId,
    setActive,
    assessment,
    /** Every lot's assessment, keyed by sample id — the strip reads the OTHER lots' state from here. */
    assessments,
    step,
    setStep,
    setSectionValue,
    setRoast,
    setDescribe,
    setCups,
    saving,
    savedAt,
    scoreOf,
    canFinalize,
    lockOf,
    /** Resolved database session id — see the field's own comment above. */
    resolvedSessionId,
  }
}
