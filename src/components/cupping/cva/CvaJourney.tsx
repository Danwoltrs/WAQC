'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useWide } from '@/components/calibration/guest/shell'
import { CVA_SECTIONS, type CvaSectionKey } from '@/lib/cva/sections'
import { cvaBand, effectiveImpression } from '@/lib/cva/scoring'
import { BOX_CAP, TASTE_CAP, MOUTH_CAP, cataForPicks } from '@/lib/cva/flavor-wheel-data'
import { useCvaSession, type CvaSampleMeta } from '@/hooks/useCvaSession'
import { describeIsEmpty, type CvaDescribe, type DescribeGroup } from '@/types/cva'
import type { LiveScore } from '@/lib/cva/scoring'
import type { CvaOverride } from '@/lib/cupping/cva-verdict'
import { useToast } from '@/hooks/use-toast'
import { ScanButton } from '@/components/cupping/scan/scan-button'
import { ScanReader } from '@/components/cupping/scan/scan-reader'
import { fetchCuppingQueueIds } from '@/lib/cupping/lot-lookup'
import { ProgressPath } from './ProgressPath'
import { RoastStep } from './RoastStep'
import { CupsStep } from './CupsStep'
import { SectionScreen } from './SectionScreen'
import { ScoreSummary } from './ScoreSummary'
import { CertifyStep } from './CertifyStep'
import { PanelStep } from './PanelStep'
import { LiveScore as LiveScorePill } from './LiveScore'
import { CVA_JOURNEY_CRUMBS, CvaBackChevron, CvaBrand, CvaShellHeader, CvaTrail } from './CvaShellHeader'
// Code-split: the wheel subtree (~110-node taxonomy + label geometry) stays out
// of the route's first-load JS; a mount-time preload warms the chunk long
// before a Describe button is reachable.
const DescribeOverlay = dynamic(
  () => import('./wheel/DescribeOverlay').then((m) => ({ default: m.DescribeOverlay })),
  { ssr: false },
)

const ROAST_ACCENT = '#6d6f54'
const SCORE_ACCENT = '#151618'
const CUPS_ACCENT = '#445763'   // dark slate, from the chart palette

/** Which overlay group a section's Describe button opens (spec §1 table). */
const GROUP_FOR: Partial<Record<CvaSectionKey, DescribeGroup>> = {
  fragrance: 'aroma',
  aroma: 'aroma',
  flavor: 'flavor_aftertaste',
  aftertaste: 'flavor_aftertaste',
  mouthfeel: 'mouthfeel',
}
const NOTE_FOR: Partial<Record<CvaSectionKey, 'acidity' | 'sweetness'>> = {
  acidity: 'acidity',
  sweetness: 'sweetness',
}

/** What each overlay group's list is called when the journey offers it before Next. */
const NUDGE_FOR: Record<DescribeGroup, { what: string; open: string }> = {
  aroma: { what: 'aromas', open: 'Open the wheel' },
  flavor_aftertaste: { what: 'flavors', open: 'Open the wheel' },
  mouthfeel: { what: 'mouthfeel descriptors', open: 'Open the list' },
}

/** Nothing recorded yet on the list this group feeds (main tastes count for the flavor box). */
function groupIsEmpty(d: CvaDescribe, g: DescribeGroup): boolean {
  if (g === 'mouthfeel') return d.mouthfeel.cata.length === 0
  if (g === 'flavor_aftertaste') return d.flavor_aftertaste.picks.length === 0 && d.flavor_aftertaste.main_tastes.length === 0
  return d.aroma.picks.length === 0
}

/**
 * The decision already on record for a lot, read from `samples.status` in the
 * session roster.
 *
 * Without this the Certify step only ever knew about a decision made in THIS
 * browser tab: `certifyDecisions` is local state, so reloading the journey (or
 * coming back to an already-certified lot) showed a bare "Certify" button with
 * nothing to say the lot had been certified minutes earlier — which reads as
 * "it didn't finalize". Anything other than a settled decision returns null so
 * an in-progress lot keeps offering Certify.
 */
function persistedDecision(status: string | null | undefined): 'approved' | 'rejected' | null {
  return status === 'approved' || status === 'rejected' ? status : null
}

type TabStatus = 'none' | 'in-progress' | 'pass' | 'fail'

const TAB_BG: Record<TabStatus, { active: string; inactive: string }> = {
  none: { active: 'bg-muted/60', inactive: '' },
  'in-progress': { active: 'bg-yellow-500/30', inactive: 'bg-yellow-500/15' },
  pass: { active: 'bg-green-500/30', inactive: 'bg-green-500/15' },
  fail: { active: 'bg-red-500/30', inactive: 'bg-red-500/15' },
}

function tabStatus(meta: CvaSampleMeta, live: LiveScore): TabStatus {
  if (live.count === 0) return 'none'
  if (!live.complete) return 'in-progress'
  if (meta.min_score == null) return 'pass'
  return live.score >= meta.min_score ? 'pass' : 'fail'
}

export function CvaJourney({ sessionId, initialLotId }: { sessionId: string; initialLotId?: string | null }) {
  const session = useCvaSession(sessionId, { initialLotId })
  const {
    samples, ready, activeId, setActive, assessment, assessments, step, setStep, setSectionValue, setRoast, setDescribe, setCups,
    saving, savedAt, scoreOf, canFinalize, lockOf,
    // The resolved database session id — sessionId (the prop/param above) is
    // usually a slug of the lot's own reference, which the finalize route does
    // not resolve. See the hook's own comment on this field.
    resolvedSessionId,
  } = session
  const { toast } = useToast()
  const router = useRouter()
  const wide = useWide()

  const [describeOpen, setDescribeOpen] = useState(false)
  const [describeGroup, setDescribeGroup] = useState<DescribeGroup>('aroma')
  const [gateOpen, setGateOpen] = useState(false)
  const [readerOpen, setReaderOpen] = useState(false)
  const gateAcked = useRef<Set<string>>(new Set())
  // Before Next leaves a section whose descriptor list is still empty, the
  // journey offers the wheel once (Daniel 2026-09-09: "before leaving the
  // screen, ask user if they want to input the aromas on the flavor wheel …
  // this goes for all notes, user can skip too"). Asked once per lot per
  // section — Fragrance and Aroma share a list but are different moments, so
  // skipping at Fragrance does not silence Aroma. Only the footer's Next asks;
  // a jump along the progress path is deliberate navigation.
  const [nudge, setNudge] = useState<{ group: DescribeGroup; sectionKey: CvaSectionKey } | null>(null)
  const nudged = useRef<Set<string>>(new Set())
  const [certifying, setCertifying] = useState(false)
  // Keyed by sample id, not one shared value: a certify response can land
  // after the cupper has already switched to a different tab (this journey is
  // genuinely multi-sample — see the tab strip below), and an outcome must
  // only ever label the sample it actually belongs to.
  const [certifyDecisions, setCertifyDecisions] = useState<Record<string, 'approved' | 'rejected' | 'pending'>>({})
  // Per lot: the finalize route said 'pending' because the cup passed but no
  // green-bean grading exists yet. Kept apart from certifyDecisions because
  // 'pending' also covers a BLOCKED lot (cup unjudged), which must not read as
  // "waiting on the grading table".
  const [awaitingGradingIds, setAwaitingGradingIds] = useState<Record<string, boolean>>({})
  /**
   * How this lot's panel is being resolved, per sample id.
   *
   * The default is the AVERAGE of every cupper. Any cupper on the session may
   * drop a colleague from it, or take one colleague's card wholesale — chosen
   * on the Panel step, committed by Certify, and frozen server-side into
   * quality_assessments.score_resolution. Keyed by sample id, like
   * certifyDecisions, so switching tabs cannot carry one lot's adjustment onto
   * another.
   */
  const [panelExcluded, setPanelExcluded] = useState<Record<string, string[]>>({})
  const [panelSource, setPanelSource] = useState<Record<string, string | null>>({})

  // The overlay mounts on first open and then stays mounted (hidden) — the
  // wheel's ~600-element mount is paid once, not on every Describe tap.
  const everOpenedDescribe = useRef(false)
  if (describeOpen) everOpenedDescribe.current = true
  const closeDescribe = useCallback(() => setDescribeOpen(false), [])

  // Warm the code-split overlay chunk right after mount so the first open
  // never waits on the network.
  useEffect(() => { void import('./wheel/DescribeOverlay') }, [])

  const live = useMemo(() => scoreOf(activeId), [scoreOf, activeId])

  // What the Certify step reports for the active lot: this session's own
  // result if one has come back, otherwise whatever the lot was already
  // decided as before the journey was opened.
  const certifyDecision =
    certifyDecisions[activeId] ??
    persistedDecision(samples.find((s) => s.id === activeId)?.status)
  // This session's own answer if Certify was pressed here, else what the lot's
  // assessment row already says (a cup approved on an earlier visit, grading
  // still missing) — so a reload does not turn a waiting lot into an undecided one.
  const activeSampleMeta = samples.find((s) => s.id === activeId)
  const awaitingGrading =
    awaitingGradingIds[activeId] ??
    (activeSampleMeta?.cup_passed === true && activeSampleMeta?.grading_pending === true)

  /**
   * Whether a lot is settled — approved or rejected, from either source.
   *
   * 'pending' is deliberately NOT settled: the finalize route returns it when a
   * lot is blocked or still awaiting grading, which is the opposite of a
   * decision. Treating it as settled would walk the cupper out of the journey
   * on a lot nobody has actually decided.
   */
  const isSettled = useCallback((sample: CvaSampleMeta | undefined): boolean => {
    if (!sample) return false
    const local = certifyDecisions[sample.id]
    if (local === 'approved' || local === 'rejected') return true
    return persistedDecision(sample.status) != null
  }, [certifyDecisions])

  const steps = useMemo(() => {
    const sectionSteps = CVA_SECTIONS.map((s) => {
      const v = effectiveImpression(assessment.sections[s.key])
      return {
        key: s.key,
        label: s.label,
        accent: s.accent,
        done: v != null,
        value: v != null ? String(v) : null,
      }
    })
    const roastLabel = assessment.roast.level
      ? assessment.roast.level.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('-')
      : null
    return [
      { key: 'roast', label: 'Roast', accent: ROAST_ACCENT, done: !!assessment.roast.level, value: roastLabel },
      ...sectionSteps,
      {
        // SCA-104 §5.4: recorded in the liquoring step, after every section, before the reveal.
        key: 'cups',
        label: 'Cups',
        accent: CUPS_ACCENT,
        done: live.complete,
        value: live.u || live.d ? `−${2 * live.u + 4 * live.d}` : null,
      },
      {
        key: 'score',
        label: 'Score',
        accent: SCORE_ACCENT,
        done: live.complete,
        value: live.complete ? Number(live.score.toFixed(2)).toString() : null,
      },
      {
        key: 'panel',
        label: 'Panel',
        accent: SCORE_ACCENT,
        done: live.complete,
        value: null,
      },
      {
        key: 'certify',
        label: 'Certify',
        accent: SCORE_ACCENT,
        // A decision made in this tab wins over the one loaded with the roster:
        // it is strictly newer, and it is the only one that can say 'pending'.
        done: certifyDecision != null,
        value: certifyDecision
          ? certifyDecision[0].toUpperCase() + certifyDecision.slice(1)
          : null,
      },
    ]
  }, [assessment, live.complete, live.score, live.u, live.d, certifyDecision])

  const last = steps.length - 1
  const activeMeta = samples.find((s) => s.id === activeId)

  // Show the lot's own reference in the address bar, never the raw session UUID
  // and never the internal lab number — the journey can be opened by either (the
  // API [id] route resolves both). Rewrite cosmetically via the History API so it
  // does NOT remount/refetch the session. A scanned card's ?lot= is dropped once
  // the journey is open (other parameters stay): kept, a reload after a tab
  // switch would reopen the scanned lot instead of the one being cupped.
  useEffect(() => {
    if (!ready || !activeMeta?.reference_slug || typeof window === 'undefined') return
    const slug = activeMeta.reference_slug
    const segs = window.location.pathname.split('/')
    const params = new URLSearchParams(window.location.search)
    const hadLot = params.has('lot')
    if (decodeURIComponent(segs[segs.length - 1]) === slug && !hadLot) return
    params.delete('lot')
    const rest = params.toString()
    const search = hadLot ? (rest ? `?${rest}` : '') : window.location.search
    segs[segs.length - 1] = encodeURIComponent(slug)
    window.history.replaceState(window.history.state, '', segs.join('/') + search)
  }, [ready, activeMeta?.reference_slug])

  // requires_descriptors soft gate — fires on ANY first transition into the
  // score step (footer button, progress-path jump, live-score pill) AND, since
  // the step is one value for the table (step-major), on a lot switch that
  // lands a still-gated lot on it — see the effect below goToStep. Soft only.
  // Fixed index 10 (roast=0, 8 sections=1..8, cups=9, score=10, panel=11, certify=12) — the Score
  // step itself, which is deliberately no longer "last" now that Certify
  // follows it; this gate must keep targeting Score specifically.
  const SCORE_STEP = 10
  const goToStep = (n: number) => {
    if (
      n === SCORE_STEP &&
      step !== SCORE_STEP &&
      activeMeta?.requires_descriptors &&
      !gateAcked.current.has(activeId) &&
      describeIsEmpty(assessment.describe)
    ) {
      setGateOpen(true)
      return
    }
    setStep(n)
  }
  // Step-major: switching to another lot while the table sits on Score shows
  // that lot's score at once, with goToStep never involved. A lot that still
  // requires descriptors gets the same nudge here that the footer would have
  // given it. The ack is per lot, so a lot already answered is not asked twice.
  useEffect(() => {
    if (
      step === SCORE_STEP &&
      activeMeta?.requires_descriptors &&
      !gateAcked.current.has(activeId) &&
      describeIsEmpty(assessment.describe)
    ) setGateOpen(true)
  }, [activeId, step, activeMeta?.requires_descriptors, assessment.describe])

  const descriptorSlotFor = (key: CvaSectionKey) => {
    const group = GROUP_FOR[key]
    if (group) {
      const d = assessment.describe
      const dots = [
        d.aroma.picks.length > 0,
        d.flavor_aftertaste.picks.length > 0 || d.flavor_aftertaste.main_tastes.length > 0,
        d.mouthfeel.cata.length > 0,
      ]
      // Locked decision 7: name the BOX this section feeds and what is left of
      // its budget. The Aroma box is one list shared by fragrance and aroma, the
      // Flavor box by flavor and aftertaste (SCA-103 §6.3.1/.2), and §6.3.1 caps
      // the BOXES on the form at five — so a per-section total is the wrong
      // number twice over. Boxes are derived from picks, the source of truth.
      const boxes = (g: 'aroma' | 'flavor_aftertaste') => cataForPicks(d[g].picks).boxes.length
      const label =
        group === 'aroma' ? `Aroma · ${boxes('aroma')} / ${BOX_CAP} boxes`
        : group === 'flavor_aftertaste'
          ? `Flavor & Aftertaste · ${boxes('flavor_aftertaste')} / ${BOX_CAP} boxes · tastes ${d.flavor_aftertaste.main_tastes.length} / ${TASTE_CAP}`
          : `Mouthfeel · ${d.mouthfeel.cata.length} / ${MOUTH_CAP}`
      return (
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => { setDescribeGroup(group); setDescribeOpen(true) }}
            className="inline-flex items-center gap-2.5 rounded-[16px] border border-border bg-card px-[22px] py-[11px] text-[13px] font-bold transition hover:-translate-y-0.5 hover:border-[var(--cva-accent)] hover:bg-[var(--cva-accent-soft)] hover:shadow-lg"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-[17px] w-[17px]">
              <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.2" />
              <path d="M12 3v2.4M21 12h-2.4M12 21v-2.4M3 12h2.4" />
            </svg>
            {label}
            <span className="ml-0.5 inline-flex gap-1" aria-hidden>
              {dots.map((on, k) => (
                <span key={k} className="h-[7px] w-[7px] rounded-full transition" style={{ background: on ? 'var(--cva-accent)' : 'var(--border)', transform: on ? 'scale(1.15)' : undefined }} />
              ))}
            </span>
          </button>
          <span className="hidden text-[11px] font-semibold text-muted-foreground sm:block">Shared across all sections · edit anytime</span>
        </div>
      )
    }
    const noteKey = NOTE_FOR[key]
    if (!noteKey) return null
    return (
      <label className="flex w-full max-w-[560px] flex-col gap-1.5 text-[10.5px] font-bold uppercase tracking-[1.4px] text-muted-foreground">
        Descriptors — freely elicited
        <input
          value={assessment.describe.notes[noteKey] ?? ''}
          onChange={(e) => setDescribe((d) => ({ ...d, notes: { ...d.notes, [noteKey]: e.target.value } }))}
          placeholder="SCA gives this section no checklist — write what you taste."
          className="h-11 rounded-[14px] border border-border bg-card px-4 text-sm font-normal normal-case tracking-normal outline-none focus:border-[var(--cva-accent)]"
        />
      </label>
    )
  }

  const accent = useMemo(() => {
    if (step === 0) return ROAST_ACCENT
    if (step >= 1 && step <= 8) return CVA_SECTIONS[step - 1].accent
    if (step === 9) return CUPS_ACCENT
    return live.complete ? cvaBand(live.score).color : SCORE_ACCENT
  }, [step, live.complete, live.score])

  const nextLabel =
    step === 0 ? 'Begin tasting'
    : step === 9 ? 'Reveal score'
    : step === SCORE_STEP ? 'Compare the panel'
    : 'Next'

  const onNext = () => {
    if (step >= 1 && step <= 8) {
      const key = CVA_SECTIONS[step - 1].key
      const group = GROUP_FOR[key]
      const tag = `${activeId}:${key}`
      if (group && !nudged.current.has(tag) && groupIsEmpty(assessment.describe, group)) {
        nudged.current.add(tag)
        setNudge({ group, sectionKey: key })
        return
      }
    }
    goToStep(Math.min(last, step + 1))
  }

  // POST the finalize decision for the active sample. session_id MUST be the
  // resolved database id, not the sessionId prop/param (usually a slug) — the
  // finalize route takes it literally with no slug resolution.
  //
  // sampleId/sampleReference are captured HERE, at call time, into locals —
  // never read from activeId again after this point. The cupper can switch
  // tabs while this request is in flight (this journey is genuinely
  // multi-sample), and every subsequent state write and toast below must
  // stay pinned to the sample this specific call was actually for.
  const handleCertify = useCallback(async (override: CvaOverride | null) => {
    if (certifying) return
    const sampleId = activeId
    const sampleReference = samples.find((s) => s.id === sampleId)?.reference ?? sampleId
    if (!resolvedSessionId) {
      toast({
        title: `Could not certify ${sampleReference}`,
        description: 'The session is still loading — try again in a moment.',
        variant: 'destructive',
      })
      return
    }
    setCertifying(true)
    try {
      const res = await fetch('/api/cupping/cva/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: resolvedSessionId,
          sample_id: sampleId,
          ...(override ? { override } : {}),
          // The panel resolution chosen on the Panel step. Empty/absent means
          // the plain average of everyone, which is the default.
          excluded_score_ids: panelExcluded[sampleId] ?? [],
          source_score_id: panelSource[sampleId] ?? null,
        }),
      })
      const data = await res.json()
      if (!res.ok || data.error) {
        toast({
          title: `Could not certify ${sampleReference}`,
          description: data.error ?? 'Something went wrong — please try again.',
          variant: 'destructive',
        })
        return
      }
      // Keyed by sampleId, not a shared value: this outcome belongs to the
      // sample this call was made for, regardless of whichever tab is active
      // by the time the response lands.
      setCertifyDecisions((prev) => ({ ...prev, [sampleId]: data.decision }))
      setAwaitingGradingIds((prev) => ({
        ...prev,
        [sampleId]: data.decision === 'pending' && data.grading_pending === true && !data.blocked,
      }))
      // Honest about what happened: branch on the safe tri-state fields
      // (decision, blocked) rather than the response's cupPassed. cupPassed is
      // boolean | null and null ("could not be judged") is not the same claim
      // as failing — a truthy check here would silently mis-style that case.
      const title =
        data.decision === 'approved' ? `${sampleReference} certified`
        : data.decision === 'rejected' ? `${sampleReference} rejected`
        : data.blocked ? `${sampleReference}: cannot certify yet`
        : `${sampleReference}: awaiting grading`
      toast({ title, description: data.message ?? data.reason })

      // Where to go now this lot is settled. NOT straight out: the journey is
      // genuinely multi-sample, and leaving on the first certify would abandon
      // every other tab mid-cup. Move to the next lot still awaiting a decision
      // and stay at this stage — under step-major every lot was tasted through
      // the sections together, so the next one is offered its own Certify, not
      // sent back to Roast. Only when this was the last one does the cupper land
      // back on the picker they came from.
      if (data.decision === 'approved' || data.decision === 'rejected') {
        const next = samples.find((s) => s.id !== sampleId && !isSettled(s))
        if (next) {
          setActive(next.id)
        } else {
          router.push('/cupping/cva')
        }
      }
    } catch {
      toast({
        title: `Could not certify ${sampleReference}`,
        description: 'Network error — please try again.',
        variant: 'destructive',
      })
    } finally {
      setCertifying(false)
    }
  }, [certifying, resolvedSessionId, activeId, samples, toast, isSettled, setActive, router, panelExcluded, panelSource])

  if (!ready) {
    return <div className="flex h-[100dvh] items-center justify-center text-sm text-muted-foreground">Loading…</div>
  }

  return (
    <div
      className="cva-root relative flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground"
      style={{ ['--cva-accent' as string]: accent }}
    >
      <div className="cva-bleed" />

      {samples.length > 1 && (
        <div className="relative z-10 flex overflow-x-auto border-b border-border sample-tabs-scroll">
          {samples.map((s, i) => {
            const st = tabStatus(s, scoreOf(s.id))
            const isActive = s.id === activeId
            const bg = isActive ? TAB_BG[st].active : TAB_BG[st].inactive
            // Step-major: on a section step the strip answers the question the
            // cupper actually has — which lots have I rated for THIS section —
            // not the lot's overall standing. Off a section step it goes back
            // to pass / fail / in progress.
            const sectionKey = step >= 1 && step <= 8 ? CVA_SECTIONS[step - 1].key : null
            const ratedHere = sectionKey ? effectiveImpression(assessments[s.id]?.sections[sectionKey]) != null : null
            const dot =
              ratedHere != null ? (ratedHere ? '#22c55e' : 'var(--cva-hair)')
              : st === 'pass' ? '#22c55e' : st === 'fail' ? '#ef4444' : st === 'in-progress' ? '#eab308' : 'var(--cva-hair)'
            return (
              <button
                key={s.id}
                type="button"
                aria-current={isActive}
                aria-label={ratedHere == null ? `${i + 1} · ${s.reference}` : `${i + 1} · ${s.reference} · ${ratedHere ? 'rated' : 'not rated'}`}
                onClick={() => setActive(s.id)}
                className={`flex shrink-0 items-center gap-2 border-r border-border px-5 py-2.5 text-left transition-colors ${bg} ${
                  isActive ? '' : 'hover:bg-accent/40'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: dot }} />
                <span className={`text-[13px] ${isActive ? 'font-bold' : 'font-medium text-muted-foreground'}`}>
                  {i + 1} · {s.reference}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* One row on a phone (Daniel 2026-09-09: the section must fit without
          scrolling): the trail and the subtitle wait for a desk, and a back
          chevron keeps a way out of this shell-less route. The pieces are
          shared with the picker (CvaShellHeader), which had no way out at all
          until 2026-09-17. */}
      <CvaShellHeader>
        <CvaBackChevron href="/cupping/cva" label="Back to Specialty (CVA)" />
        <CvaBrand className="hidden sm:flex" />
        {/* Phones: the lot's reference replaces the brand, with the scan button beside it. */}
        <span data-testid="phone-reference" className="min-w-0 flex-1 truncate text-[14px] font-semibold sm:hidden">
          {activeMeta?.reference}
        </span>
        {!wide && !describeOpen && !gateOpen && <ScanButton onClick={() => setReaderOpen(true)} />}
        <CvaTrail crumbs={CVA_JOURNEY_CRUMBS} current={activeMeta?.reference ?? 'CVA cupping'}>
          {activeMeta?.reference_secondary && (
            <>
              {' · '}
              <span className="text-muted-foreground">{activeMeta.reference_secondary}</span>
            </>
          )}
          {' · '}
          {saving ? 'Saving…' : savedAt ? 'Saved' : 'Specialty · SCA CVA 2024'}
        </CvaTrail>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {!wide && (
            <Link href="/cupping" className="flex h-9 shrink-0 items-center rounded-full border-[0.5px] border-border px-3 text-[13px]">
              Commodity lots
            </Link>
          )}
          <LiveScorePill live={live} onClick={() => goToStep(SCORE_STEP)} />
        </div>
      </CvaShellHeader>

      {!wide && (
        <ScanReader
          open={readerOpen}
          onClose={() => setReaderOpen(false)}
          here={samples.map((s, i) => ({ id: s.id, label: `${i + 1} · ${s.reference}` }))}
          onHere={setActive}
          onGo={router.push}
          queueIds={fetchCuppingQueueIds}
        />
      )}

      {lockOf(activeId)?.message && (
        <p className="mx-3 mt-3 rounded-[12px] bg-muted px-3 py-2 text-[13px] text-muted-foreground sm:mx-6">
          {lockOf(activeId)?.message}
        </p>
      )}

      <div className="relative z-10 border-b border-border px-3 sm:px-6">
        <ProgressPath steps={steps} current={step} onJump={goToStep} />
      </div>

      <div className="relative z-[2] flex flex-1 flex-col overflow-y-auto min-h-0">
        <div className="m-auto flex w-full max-w-[880px] flex-col px-4 py-3 sm:px-6 sm:py-6">
          <main className="flex w-full justify-center">
          {step === 0 && <RoastStep roast={assessment.roast} onChange={setRoast} />}
          {step >= 1 && step <= 8 && (() => {
            const section = CVA_SECTIONS[step - 1]
            // Overall has no intensity (SCA-103 rates seven); narrowed once for the callbacks below.
            const iKey = section.key === 'overall' ? null : section.key
            return (
              <SectionScreen
                key={`${activeId}:${section.key}`}
                section={section}
                index={step}
                total={8}
                value={assessment.sections[section.key]}
                onChange={(patch) => setSectionValue(section.key, patch)}
                intensity={section.key === 'overall' ? undefined : assessment.describe.intensities[section.key]}
                onIntensityChange={
                  section.key === 'overall' ? undefined
                  : (v) => setDescribe((d) => ({ ...d, intensities: { ...d.intensities, [section.key]: v } }))
                }
                intensityFinal={iKey ? assessment.describe.intensities_final[iKey] : undefined}
                onIntensityFinalChange={
                  iKey
                    ? (v) => setDescribe((d) => {
                        // undefined = the second mark was withdrawn: the key goes, the original stays (§6.2)
                        const f = { ...d.intensities_final }
                        if (v == null) delete f[iKey]; else f[iKey] = v
                        return { ...d, intensities_final: f }
                      })
                    : undefined
                }
                descriptorSlot={descriptorSlotFor(section.key)}
              />
            )
          })()}
          {step === 9 && (
            // Keyed by sample like the steps around it: an untyped defect lives
            // only in this component's state until its type is picked (§5.4.1),
            // and must never carry across lots.
            <CupsStep key={activeId} cups={assessment.cups} onChange={setCups} />
          )}
          {step === 10 && (
            <ScoreSummary
              assessment={assessment}
              live={live}
              subtitle={
                [activeMeta?.reference, activeMeta?.reference_secondary].filter(Boolean).join(' · ') || undefined
              }
              onJump={(s) => setStep(s)}
            />
          )}
          {step === 11 && (
            <PanelStep
              // Keyed by sample for the same reason CertifyStep is: step is
              // one value for the whole table (step-major), so switching tabs while both sit on this
              // step would otherwise not remount and would show the previous
              // lot's panel.
              key={activeId}
              sessionId={resolvedSessionId ?? ''}
              sampleId={activeId}
              reference={activeMeta?.reference ?? ''}
              canAdjust
              excludedCupperIds={new Set(panelExcluded[activeId] ?? [])}
              onToggleExcluded={(cupperId) => {
                setPanelExcluded((prev) => {
                  const current = prev[activeId] ?? []
                  const next = current.includes(cupperId)
                    ? current.filter((id) => id !== cupperId)
                    : [...current, cupperId]
                  return { ...prev, [activeId]: next }
                })
                // "Use Ana's card, but not Ana" has no meaning — and left
                // standing it certifies on nothing: the server looks for Ana
                // among the rows Ana was filtered out of, gets no score, and
                // stamps the lot unjudgeable.
                setPanelSource((prev) =>
                  prev[activeId] === cupperId ? { ...prev, [activeId]: null } : prev,
                )
              }}
              sourceCupperId={panelSource[activeId] ?? null}
              onSelectSource={(cupperId) =>
                setPanelSource((prev) => ({ ...prev, [activeId]: cupperId }))
              }
            />
          )}
          {step === 12 && (
            <CertifyStep
              // Keyed by sample, exactly like SectionScreen above: step is
              // one value for the whole table (step-major), so two tabs
              // can both sit at step 12 and switching between them would
              // otherwise NOT unmount this component — leaving an open
              // override draft (comment included) attached to whichever
              // sample is now active. That comment becomes
              // quality_assessments.cva_override_comment, an audit-trail
              // field: it must never carry across samples.
              key={activeId}
              reference={activeMeta?.reference ?? ''}
              score={live.score}
              minScore={activeMeta?.min_score ?? null}
              canFinalize={canFinalize}
              busy={certifying}
              onCertify={handleCertify}
              // Only a settled decision reaches the step: 'pending' means
              // blocked or awaiting grading, which must still read as undecided.
              decision={certifyDecision === 'pending' ? null : certifyDecision}
              awaitingGrading={awaitingGrading}
              certificateHref={
                certifyDecision === 'approved' || certifyDecision === 'rejected'
                  ? `/certificates?open=${activeId}`
                  : null
              }
            />
          )}
          </main>

          <footer className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 sm:mt-7 sm:pt-5">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep(Math.max(0, step - 1))}
          className="inline-flex items-center gap-2 rounded-[16px] border border-border px-5 py-2.5 text-sm font-bold text-muted-foreground transition disabled:pointer-events-none disabled:opacity-35 sm:px-6 sm:py-3"
        >
          Back
        </button>
        <p className="hidden flex-1 text-center text-[11.5px] font-medium text-muted-foreground sm:block">
          Tap or drag across the blocks, or type 1–9. Your score saves automatically.
        </p>
        <button
          type="button"
          disabled={step === last}
          onClick={onNext}
          className="inline-flex items-center gap-2 rounded-[16px] px-6 py-2.5 text-sm font-bold text-white transition disabled:pointer-events-none disabled:opacity-35 sm:px-7 sm:py-3"
          style={{ background: 'var(--cva-accent)', boxShadow: '0 6px 18px var(--cva-accent-soft)' }}
        >
          {nextLabel}
        </button>
          </footer>
        </div>
      </div>

      {(everOpenedDescribe.current || describeOpen) && (
        <DescribeOverlay
          open={describeOpen}
          group={describeGroup}
          onGroupChange={setDescribeGroup}
          describe={assessment.describe}
          onDescribe={setDescribe}
          onClose={closeDescribe}
          // Step-major: the cupper describes one section across every lot, so the
          // overlay carries the same lot strip the journey does rather than making
          // them close it to switch.
          samples={samples}
          activeSampleId={activeId}
          onSampleChange={setActive}
        />
      )}

      {nudge && (() => {
        const n = NUDGE_FOR[nudge.group]
        const title = `Add ${n.what} first?`
        return (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/40">
            <div role="dialog" aria-modal aria-label={title} className="w-[min(92vw,420px)] rounded-[20px] border border-border bg-background p-6 shadow-2xl">
              <h3 className="text-sm font-bold">{title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Nothing is on the {CVA_SECTIONS.find((s) => s.key === nudge.sectionKey)?.label ?? ''} list for this lot yet. Add {n.what} now, or skip and carry on.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setNudge(null); goToStep(Math.min(last, step + 1)) }}
                  className="rounded-[12px] border border-border px-4 py-2 text-sm font-semibold"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={() => { setNudge(null); setDescribeGroup(nudge.group); setDescribeOpen(true) }}
                  className="rounded-[12px] px-4 py-2 text-sm font-bold text-white"
                  style={{ background: 'var(--cva-accent)' }}
                >
                  {n.open}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {gateOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40">
          <div className="w-[min(92vw,420px)] rounded-[20px] border border-border bg-background p-6 shadow-2xl">
            <h3 className="text-sm font-bold">No descriptors recorded</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              This quality requires flavor notes. Reveal the score anyway?
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                // Raised on arrival (a lot switch): the score is already showing
                // behind the gate, so "keep describing" steps the table back to
                // Cups — where the footer's "Reveal score" would have been pressed.
                onClick={() => { setGateOpen(false); if (step === SCORE_STEP) setStep(SCORE_STEP - 1) }}
                className="rounded-[12px] border border-border px-4 py-2 text-sm font-semibold"
              >
                Keep describing
              </button>
              <button
                type="button"
                onClick={() => { gateAcked.current.add(activeId); setGateOpen(false); setStep(SCORE_STEP) }}
                className="rounded-[12px] px-4 py-2 text-sm font-bold text-white"
                style={{ background: 'var(--cva-accent)' }}
              >
                Reveal anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
