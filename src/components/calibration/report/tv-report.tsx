'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Download, Loader2, Maximize2, Minimize2 } from 'lucide-react'
import { LOCALE_TAGS, LOCALES, LOCALE_NAMES, isLocale, type Locale } from '@/lib/calibration/i18n'
import { lotFactsLine } from '@/lib/calibration/lot-facts'
import { overallRanking, type CalibrationReport, type ReportLot, type ReportNote } from '@/lib/calibration/report'
import { cupperLetters, cupperRows, furthestOn, hasTotals, niceDomain, signed, ticks } from '@/lib/calibration/standings'
import { quarter } from '@/lib/calibration/stats'
import type { CalibrationSample } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { flightOf, flightsOf } from '@/lib/calibration/flights'
import { isGraded } from '@/lib/calibration/grading'
import { AgreementList, AgreementWheel } from '../agreement-chart'
import { AttributeGrid, AttributeRadar, GradingChart } from '../attribute-charts'
import { CupMap } from '../cup-map'
import { cupperNames } from '@/lib/calibration/cup-map'
import { NoteTally, SameNotes } from './note-tally'
import { downloadPdf } from '../download-report'
import { CalibrationI18nProvider, useI18n } from '../i18n-context'
import { staffApi } from '../staff/api'

/**
 * The calibration report for the TV. The laptop opens it in its own window,
 * moves that window to the TV and goes full screen; arrow keys, Page Up/Down
 * or a presentation clicker step through it. One 16:9 stage, scaled to the
 * screen: every size is in em of a base that is 1/64 of the stage width
 * (30 px on a 1080p TV), so it reads the same on a laptop and across a room.
 */

type Slide =
  | { key: string; kind: 'title' }
  /** `scores`: the table's radar, every cupper's row, or nothing scored. */
  | { key: string; kind: 'lot'; lot: ReportLot; scores: 'radar' | 'grid' | null }
  | { key: string; kind: 'flight'; flight: number; lots: ReportLot[] }
  /**
   * `flight` null: the whole session's ranking, across every flight when
   * `overall`; `comments`: the ranking notes go on this one.
   */
  | { key: string; kind: 'ranking'; flight: number | null; comments: boolean; overall?: boolean }
  /** The close: every lot's totals, then how far each cupper sat from the table. */
  | { key: string; kind: 'scores' }
  | { key: string; kind: 'cuppers' }

const REFRESH_MS = 20_000
const IDLE_MS = 2500

/**
 * How many terms of the notes' tally fit a column under the attribute
 * profile: seven under the radar of eight attributes, one fewer for each
 * attribute past that.
 */
const tallyUnderProfile = (lot: ReportLot) => Math.max(3, 7 - Math.max(0, lot.attributes.length - 8))

/**
 * Every cupper's scores on the screen: when the table agreed to share, or
 * when the presenter turns names on. Otherwise the radar of the table.
 */
const everyCupper = (report: CalibrationReport, showNames: boolean) => report.session.share_results || showNames

/**
 * A slide per lot: flavors, the cups with what they were rejected for, the
 * attribute profile (the table's radar, or every cupper's row), what the
 * notes say as a tally, and the green grading when Wolthers graded the lot.
 * The grading stays off while the lot names are hidden, as on the guests'
 * phones.
 */
function slidesFor(report: CalibrationReport, showLots: boolean, showNames: boolean): Slide[] {
  const out: Slide[] = [{ key: 'title', kind: 'title' }]
  const lotSlides = (lot: ReportLot) => {
    const scored = lot.attributes.some((r) => r.values.length)
    out.push({ key: `${lot.sample.id}:lot`, kind: 'lot', lot, scores: scored ? (everyCupper(report, showNames) ? 'grid' : 'radar') : null })
  }
  const flights = flightsOf(report.lots.map((l) => l.sample))
  if (flights.length < 2) {
    report.lots.forEach(lotSlides)
    if (report.lots.length > 1) out.push({ key: 'ranking', kind: 'ranking', flight: null, comments: true })
  } else {
    // A section a flight: its title, its lots, then how the table ranked them;
    // then every flight's lots ranked together, with the ranking comments.
    for (const f of flights) {
      const lots = report.lots.filter((l) => flightOf(l.sample) === f)
      out.push({ key: `flight:${f}`, kind: 'flight', flight: f, lots })
      lots.forEach(lotSlides)
      if (lots.length > 1) out.push({ key: `ranking:${f}`, kind: 'ranking', flight: f, comments: false })
    }
    out.push({ key: 'ranking:all', kind: 'ranking', flight: null, comments: true, overall: true })
  }
  // The close: how the table scored every lot, and how close each cupper sat.
  if (hasTotals(report.standings)) {
    out.push({ key: 'scores', kind: 'scores' })
    if (cupperRows(report.people, report.standings.cuppers).length > 1) out.push({ key: 'cuppers', kind: 'cuppers' })
  }
  return out
}

/**
 * `sessionRef` is the session's id or its title-and-date address, as the page
 * was opened; the address bar then shows the title and date.
 */
export function TvReport({ sessionRef }: { sessionRef: string }) {
  const [report, setReport] = useState<CalibrationReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [locale, setLocale] = useState<Locale | null>(null)
  // Names start off in a personal calibration (guests never see each other's
  // names or scores there) and on when the table agreed to share.
  const [showNames, setShowNames] = useState<boolean | null>(null)
  const [showLots, setShowLots] = useState<boolean | null>(null)
  const [slideKey, setSlideKey] = useState('title')
  const [idle, setIdle] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  // An iPhone has no full screen for a page: no button there
  const [canFullscreen, setCanFullscreen] = useState(true)
  useEffect(() => setCanFullscreen(document.fullscreenEnabled !== false), [])
  const [downloading, setDownloading] = useState(false)

  // Once loaded, the session is read by its id: renaming it or moving its date
  // keeps the TV going, and the address follows.
  const idRef = useRef<string | null>(null)
  const load = useCallback(async () => {
    try {
      const r = await staffApi<{ report: CalibrationReport; slug?: string }>(`/api/calibration/sessions/${encodeURIComponent(idRef.current ?? sessionRef)}/report`)
      setReport(r.report)
      idRef.current = r.report.session.id
      const path = r.slug ? `/calibration/${r.slug}/report` : null
      if (path && window.location.pathname !== path) window.history.replaceState(window.history.state, '', `${path}${window.location.search}`)
      setError(null)
      setLocale((cur) => cur ?? (isLocale(r.report.session.default_locale) ? r.report.session.default_locale : 'en'))
      // A blind session keeps the lot names off the screen until the reveal.
      const revealed = r.report.session.status === 'revealed' || r.report.session.status === 'closed'
      setShowLots((cur) => cur ?? !(r.report.session.blind && !revealed))
      setShowNames((cur) => cur ?? r.report.session.share_results)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the report')
    }
  }, [sessionRef])

  useEffect(() => {
    load()
    const t = setInterval(() => document.visibilityState === 'visible' && load(), REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    if (report) document.title = `${report.session.title} · Report`
  }, [report])

  const names = showNames ?? false
  const slides = useMemo(() => (report ? slidesFor(report, showLots ?? true, names) : []), [report, showLots, names])
  // The slide is remembered by key, so a refresh that adds notes keeps the
  // presenter on the lot they were on.
  // A switch that adds or drops a lot's slides (the scores slide) keeps the
  // presenter on that lot.
  const exact = slides.findIndex((s) => s.key === slideKey)
  const lotId = slideKey.split(':')[0]
  const index = Math.max(0, exact >= 0 ? exact : slides.findIndex((s) => s.key.startsWith(`${lotId}:`)))
  const go = useCallback((to: number) => {
    const s = slides[Math.max(0, Math.min(slides.length - 1, to))]
    if (s) setSlideKey(s.key)
  }, [slides])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen?.().catch(() => {})
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey || e.altKey) return
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(index + 1) }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(index - 1) }
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(slides.length - 1)
      else if (e.key === 'f' || e.key === 'F') toggleFullscreen()
    }
    const onFs = () => setFullscreen(!!document.fullscreenElement)
    window.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFs)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFs) }
  }, [go, index, slides.length, toggleFullscreen])

  // The controls and the pointer fade out while the room is reading; a move,
  // a click or a tap brings them back.
  const wakeRef = useRef<() => void>(() => {})
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const wake = () => { setIdle(false); clearTimeout(t); t = setTimeout(() => setIdle(true), IDLE_MS) }
    wakeRef.current = wake
    wake()
    window.addEventListener('pointermove', wake)
    return () => { clearTimeout(t); window.removeEventListener('pointermove', wake) }
  }, [])
  // On a phone or tablet: swipe to turn the page
  const swipe = useRef<{ x: number; y: number } | null>(null)

  if (!report || !locale) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background p-6 text-center text-muted-foreground">
        {error ?? 'Loading the report…'}
        {error && <button type="button" onClick={load} className="mt-4 block w-full underline underline-offset-4">Try again</button>}
      </div>
    )
  }

  const slide = slides[index]
  const blindHidden = report.session.blind && report.session.status !== 'revealed' && report.session.status !== 'closed'

  return (
    <CalibrationI18nProvider locale={locale}>
      <div className={cn('fixed inset-0 select-none bg-background text-foreground [container-type:size]', idle && 'cursor-none')}>
        <div
          className="absolute inset-0 grid place-items-center"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('[data-controls]')) return
            // with a finger, the first tap on a quiet screen only brings the controls back
            const touch = window.matchMedia('(pointer: coarse)').matches
            wakeRef.current()
            if (idle && touch) return
            go(e.clientX < window.innerWidth / 4 ? index - 1 : index + 1)
          }}
          onTouchStart={(e) => {
            const t = e.touches[0]
            swipe.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null
          }}
          onTouchEnd={(e) => {
            const from = swipe.current
            swipe.current = null
            if (!from) return
            const t = e.changedTouches[0]
            const dx = t.clientX - from.x
            if (Math.abs(dx) < 50 || Math.abs(dx) < 1.5 * Math.abs(t.clientY - from.y)) return
            e.preventDefault() // no click after the swipe
            go(dx < 0 ? index + 1 : index - 1)
          }}
        >
          <div
            // The app's body sets a fixed 20 px line height; slide text scales with the screen.
            className="relative flex flex-col overflow-hidden leading-[1.35]"
            style={{
              width: 'min(100cqw, calc(100cqh * 16 / 9))',
              height: 'min(100cqh, calc(100cqw * 9 / 16))',
              fontSize: 'calc(min(100cqw, calc(100cqh * 16 / 9)) / 64)',
            }}
          >
            <SlideView slide={slide} report={report} showNames={names} showLots={showLots ?? true} />
            <footer className="flex shrink-0 items-center justify-between px-[3em] pb-[1.4em] text-[0.6em] text-muted-foreground">
              <span className="truncate">{report.session.title}</span>
              <span className="tabular-nums">{index + 1} / {slides.length}</span>
            </footer>
          </div>
        </div>

        <div
          data-controls
          className={cn(
            'absolute right-4 top-4 flex max-w-[calc(100%-1rem)] items-center gap-1 overflow-x-auto rounded-full border-[0.5px] border-border bg-background/90 p-1 text-[13px] shadow-sm backdrop-blur transition-opacity max-sm:right-2 max-sm:top-[max(0.5rem,env(safe-area-inset-top))]',
            idle ? 'pointer-events-none opacity-0' : 'opacity-100',
          )}
        >
          <ControlButton label="Previous" onClick={() => go(index - 1)} disabled={index === 0}><ChevronLeft className="h-4 w-4" /></ControlButton>
          {/* the slide footer carries the page count on a phone */}
          <span className="w-14 shrink-0 text-center tabular-nums max-sm:hidden">{index + 1} / {slides.length}</span>
          <ControlButton label="Next" onClick={() => go(index + 1)} disabled={index === slides.length - 1}><ChevronRight className="h-4 w-4" /></ControlButton>
          <span className="mx-1 h-5 w-px shrink-0 bg-border max-sm:hidden" aria-hidden />
          <select
            aria-label="Language"
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
            className="h-8 shrink-0 rounded-full bg-transparent px-2 font-medium outline-none hover:bg-muted coarse:h-10"
          >
            {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
          </select>
          <Toggle on={names} onClick={() => setShowNames(!names)}>Names</Toggle>
          {(blindHidden || showLots === false) && <Toggle on={!!showLots} onClick={() => setShowLots((v) => !v)}>Lot names</Toggle>}
          <ControlButton
            label={downloading ? 'Preparing the PDF…' : `Download PDF (${LOCALE_NAMES[locale]})`}
            disabled={downloading}
            onClick={async () => {
              // The PDF follows the screen: its language, names and lot names.
              setDownloading(true)
              const q = new URLSearchParams({ lang: locale, names: names ? '1' : '0', lots: showLots === false ? '0' : '1' })
              try {
                await downloadPdf(`/api/calibration/sessions/${report.session.id}/report/pdf?${q}`, { fallbackName: `calibration-report-${locale}.pdf` })
              } catch (e) {
                window.alert(e instanceof Error ? e.message : 'Could not create the PDF')
              } finally {
                setDownloading(false)
              }
            }}
          >
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          </ControlButton>
          {canFullscreen && (
            <ControlButton label={fullscreen ? 'Exit full screen' : 'Full screen (F)'} onClick={toggleFullscreen}>
              {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </ControlButton>
          )}
        </div>

        <RotateHint />
      </div>
    </CalibrationI18nProvider>
  )
}

function ControlButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="grid h-8 w-8 shrink-0 place-items-center rounded-full hover:bg-muted disabled:opacity-30 coarse:h-10 coarse:w-10">
      {children}
    </button>
  )
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn('h-8 shrink-0 rounded-full px-3 font-medium coarse:h-10', on ? 'bg-foreground text-background' : 'hover:bg-muted')}>
      {children}
    </button>
  )
}

/* ---------- slides ---------- */

function SlideView({ slide, report, showNames, showLots }: { slide: Slide; report: CalibrationReport; showNames: boolean; showLots: boolean }) {
  if (slide.kind === 'title') return <TitleSlide report={report} />
  if (slide.kind === 'ranking') return <RankingSlide slide={slide} report={report} showNames={showNames} showLots={showLots} />
  if (slide.kind === 'flight') return <FlightSlide slide={slide} showLots={showLots} />
  if (slide.kind === 'scores') return <ScoresSlide report={report} showLots={showLots} />
  if (slide.kind === 'cuppers') return <CuppersSlide report={report} showNames={showNames} />
  return <LotSlide slide={slide} report={report} showNames={showNames} showLots={showLots} />
}

const heading = 'text-[0.62em] font-semibold uppercase tracking-[0.08em] text-muted-foreground'
const charcoal = 'text-[#333333] dark:text-foreground'

function Logo({ className }: { className?: string }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logos/wolthers-logo-green.svg" alt="Wolthers & Associates" className={cn('w-auto dark:hidden', className)} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logos/wolthers-logo-off-white.svg" alt="" aria-hidden className={cn('hidden w-auto dark:block', className)} />
    </>
  )
}

/** A 16:9 deck on a phone held upright is small: say so. */
function RotateHint() {
  const i = useI18n()
  return (
    <p className="pointer-events-none absolute inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] hidden px-4 text-center text-[13px] text-muted-foreground [@media(orientation:portrait)_and_(max-width:639px)]:block">
      {i.t('turn_sideways')}
    </p>
  )
}

function lotTitle(sample: CalibrationSample, showLots: boolean, t: ReturnType<typeof useI18n>['t']): string {
  return showLots && sample.name ? sample.name : t('sample_n', { n: sample.position })
}

function TitleSlide({ report }: { report: CalibrationReport }) {
  const i = useI18n()
  const s = report.session
  const date = new Date(`${s.session_date}T12:00:00`).toLocaleDateString(LOCALE_TAGS[i.locale], { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center px-[3em]">
      <Logo className="mb-[2.2em] h-[2.6em] self-start" />
      <p className={heading}>{i.t('calibration')}</p>
      <h1 className={cn('mt-[0.2em] text-[3.2em] font-bold leading-[1.05]', charcoal)}>{s.title}</h1>
      <p className="mt-[0.6em] text-[1.1em] text-muted-foreground">{[date, s.location].filter(Boolean).join(' · ')}</p>
      {report.companies.length > 0 && (
        <div className="mt-[1.6em] flex flex-wrap gap-[0.5em]">
          {report.companies.map((c) => (
            <span key={c.id} className="rounded-full bg-muted px-[0.8em] py-[0.3em] text-[0.9em] font-medium">
              {c.name}
            </span>
          ))}
        </div>
      )}
      <p className="mt-[1.6em] text-[1em]">
        {i.t('samples_count', { n: report.lots.length })} · {i.t('report_cuppers', { n: report.cuppers })}
      </p>
    </div>
  )
}

function SlideHeader({ eyebrow, title, facts }: { eyebrow: string; title: string; facts?: string }) {
  return (
    <header className="flex shrink-0 items-start justify-between gap-[2em] px-[3em] pt-[2em]">
      <TitleBlock eyebrow={eyebrow} title={title} facts={facts} />
      <Logo className="mt-[0.3em] h-[1.4em] shrink-0" />
    </header>
  )
}

/** The slide's eyebrow, title and facts; in a narrow column the title wraps. The facts take two lines at most. */
function TitleBlock({ eyebrow, title, facts, wrap = false }: { eyebrow: string; title: string; facts?: string; wrap?: boolean }) {
  return (
    <div className="min-w-0">
      <p className={heading}>{eyebrow}</p>
      <h2 className={cn('mt-[0.1em] text-[2.1em] font-bold leading-tight', wrap ? 'line-clamp-2' : 'truncate', charcoal)}>{title}</h2>
      {facts && <p className={cn('mt-[0.2em] line-clamp-2 leading-snug text-muted-foreground', wrap ? 'text-[0.7em]' : 'text-[0.8em]')}>{facts}</p>}
    </div>
  )
}

/** Shrinks its content in steps until it fits the space left on the slide. */
function Fit({ children, className, min = 0.7 }: { children: ReactNode; className?: string; min?: number }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const o = outer.current
    const n = inner.current
    // what a bottom padding keeps clear counts as full
    const room = o ? o.clientHeight - (parseFloat(getComputedStyle(o).paddingBottom) || 0) : 0
    if (o && n && n.offsetTop - o.offsetTop + n.scrollHeight > room + 1 && scale > min) setScale((s) => Math.max(min, Math.round((s - 0.05) * 100) / 100))
  }, [scale, children, min])
  useEffect(() => {
    const o = outer.current
    if (!o || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setScale(1))
    ro.observe(o)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={outer} data-fit={scale} className={cn('min-h-0 flex-1 overflow-hidden px-[3em] pt-[1.4em]', className)}>
      <div ref={inner} style={{ fontSize: `${scale}em` }}>{children}</div>
    </div>
  )
}

/** How small a lot's slide may get to keep everything about the lot on it. */
const LOT_FIT_MIN = 0.55
/** The width, in em of the slide, of the column every cupper's scores sit in. */
const GRID_COLUMN = 32
/** The height, in em of the slide, every cupper's scores may take, leaving room for the notes. */
const GRID_ROOM = 22

/**
 * One size for every cupper's scores on every lot of the session: small
 * enough for the most attributes to fit across the column and the most
 * cuppers down it, whatever else a lot's slide holds.
 */
function gridSizeOf(report: CalibrationReport): number {
  const attributes = Math.max(1, ...report.lots.map((l) => l.attributes.length))
  const cuppers = Math.max(1, ...report.lots.map((l) => new Set(l.attributes.flatMap((r) => r.values.map((v) => v.by))).size))
  return Math.min(0.85, GRID_COLUMN / (7.5 + attributes * 4.6), GRID_ROOM / (7.5 + cuppers * 1.9))
}

function LotSlide({ slide, report, showNames, showLots }: { slide: Extract<Slide, { kind: 'lot' }>; report: CalibrationReport; showNames: boolean; showLots: boolean }) {
  const i = useI18n()
  const { lot } = slide
  const s = lot.sample
  const facts = showLots
    ? lotFactsLine(i.locale, s)
    : ''
  const eyebrow = i.t('sample_n', { n: s.position })
  const profile = slide.scores !== null
  const graded = showLots && !!s.grading && isGraded(s.grading)
  // the tally takes what the rows of cuppers leave under them
  const tallyRows = slide.scores === 'grid' ? Math.max(3, 8 - Math.ceil(lot.scored_by / 2)) : slide.scores === 'radar' ? tallyUnderProfile(lot) : 7
  const notesBlock = (
    <section>
      <div className="mb-[0.8em] flex items-baseline justify-between gap-[1em]">
        <h3 className={heading}>{i.t('notes')}</h3>
        {lot.notes.length > 0 && <span className="text-right text-[0.62em] text-muted-foreground">{i.t('notes_tally_hint', { n: lot.notes.length })}</span>}
      </div>
      {/* Beside every cupper's scores, the quoted notes go under the radar. */}
      <NoteTally notes={lot.notes} columns={slide.scores === 'radar' || (slide.scores === 'grid' && !graded) ? 2 : 1} rows={tallyRows} quotes={slide.scores !== 'grid'} />
    </section>
  )
  const flavors = (
    <section>
      <h3 className={cn(heading, 'mb-[0.8em]')}>{i.t('aromas_flavors')}</h3>
      {lot.descriptors.length === 0 ? (
        <p className="text-muted-foreground">{i.t('no_descriptors')}</p>
      ) : (
        <div className="flex items-start gap-[1.4em]">
          <AgreementWheel descriptors={lot.descriptors} total={lot.scored_by} className={profile ? 'w-[7.5em]' : 'w-[9.5em]'} />
          <AgreementList rows={lot.descriptors} total={lot.scored_by} max={profile ? 7 : 9} className="flex-1 pt-[0.2em] text-[0.78em]" />
        </div>
      )}
    </section>
  )
  const defects = (
    <section>
      <h3 className={cn(heading, 'mb-[0.8em]')}>{i.t('defects_found')}</h3>
      <CupMap cups={lot.cups} layout={report.session.cup_layout} unit="0.2em" who={showNames ? cupperNames(report.people) : undefined} />
    </section>
  )
  const grading = graded && s.grading ? (
    <section>
      <h3 className={cn(heading, 'mb-[0.8em]')}>{`${i.t('green_grading')} · Wolthers`}</h3>
      <GradingChart grading={s.grading} className="text-[0.8em]" />
    </section>
  ) : null
  const fitKey = `${slide.key}:${showNames}:${showLots}:${i.locale}`
  if (profile) {
    // Two columns from the top: the lot, what the table tasted, the cups and
    // the grading; beside them, how it scored, level with the title, then
    // the notes. Every cupper's row takes a wider column than the radar, in
    // type small enough for all the attributes to fit across it; the table's
    // radar, the quoted notes under it, goes beside the notes' tally, or
    // where the grading would be when the lot has none.
    const grid = slide.scores === 'grid'
    const gridSize = gridSizeOf(report)
    const radar = (
      <div>
        <AttributeRadar rows={lot.attributes} compact numbers={false} className={graded ? undefined : 'mx-auto max-w-[14em] [&>div:last-child]:justify-center'} />
        <SameNotes notes={lot.notes} className="mt-[0.6em]" />
      </div>
    )
    return (
      <>
        <Logo className="absolute right-[3em] top-[1em] h-[1.4em]" />
        {/* Each side fits on its own: what the left holds never shrinks the
            scores, which keep one size on every lot; only the notes under
            them give way. */}
        <div className={cn('grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-x-[2.5em] px-[3em] pb-[0.8em] pt-[2em]', grid ? 'grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]')}>
          <Fit key={fitKey} className="p-0" min={LOT_FIT_MIN}>
            <div className="space-y-[1.6em]">
              <TitleBlock eyebrow={eyebrow} title={lotTitle(s, showLots, i.t)} facts={facts} wrap />
              {flavors}
              {defects}
              {grading}
              {grid && !graded && (
                <section>
                  <h3 className={cn(heading, 'mb-[0.8em]')}>{i.t('attribute_profile')}</h3>
                  {radar}
                </section>
              )}
            </div>
          </Fit>
          <div className="flex min-h-0 flex-col">
            <section className="shrink-0">
              <h3 className={cn(heading, 'mb-[0.8em]')}>{i.t('attribute_profile')}</h3>
              {/* Clear of the logo above the table's column names. */}
              {grid ? (
                <div className="mt-[1em]" style={{ fontSize: `${gridSize}em` }}>
                  <AttributeGrid rows={lot.attributes} people={report.people} showNames={showNames} />
                </div>
              ) : (
                <AttributeRadar rows={lot.attributes} compact className="mt-[1em]" />
              )}
            </section>
            <Fit key={fitKey} className="px-0 pb-0 pt-[1.4em]" min={LOT_FIT_MIN}>
              {grid && graded ? (
                <div className="grid grid-cols-[minmax(0,0.6fr)_minmax(0,1fr)] items-start gap-x-[1.6em]">
                  {radar}
                  {notesBlock}
                </div>
              ) : (
                notesBlock
              )}
            </Fit>
          </div>
        </div>
      </>
    )
  }
  return (
    <>
      <SlideHeader eyebrow={eyebrow} title={lotTitle(s, showLots, i.t)} facts={facts} />
      <Fit key={fitKey} className="pb-[0.8em]" min={LOT_FIT_MIN}>
        <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-[3em]">
          <div className="space-y-[1.6em]">
            {flavors}
            {defects}
            {grading}
          </div>
          {notesBlock}
        </div>
      </Fit>
    </>
  )
}

function Note({ note, showNames }: { note: ReportNote; showNames: boolean }) {
  const i = useI18n()
  const by = note.is_host ? [note.name, i.t('wolthers_reference')] : [note.name, note.company]
  return (
    <figure className="mb-[0.9em] break-inside-avoid last:mb-0">
      <blockquote className="whitespace-pre-line text-[0.95em] leading-[1.35]">{note.text}</blockquote>
      {showNames && (
        <figcaption className="mt-[0.2em] flex items-center gap-[0.4em] text-[0.62em] text-muted-foreground">
          {note.is_host && <span className="h-[0.6em] w-[0.6em] rounded-full bg-[var(--cal-ref)]" aria-hidden />}
          {by.filter(Boolean).join(' · ')}
        </figcaption>
      )}
    </figure>
  )
}

/** A flight's opening slide: its number and the lots in it. */
function FlightSlide({ slide, showLots }: { slide: Extract<Slide, { kind: 'flight' }>; showLots: boolean }) {
  const i = useI18n()
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center px-[3em]">
      <Logo className="absolute right-[3em] top-[1em] h-[1.4em]" />
      <p className={heading}>{i.t('samples_count', { n: slide.lots.length })}</p>
      <h1 className={cn('mt-[0.2em] text-[3.2em] font-bold leading-[1.05]', charcoal)}>{i.t('flight_n', { n: slide.flight })}</h1>
      {/* the lots' details take the slide's width, two lines at most each */}
      <ol className={cn('mt-[1.4em] grid grid-cols-2 gap-x-[2em] text-[1em]', showLots ? 'gap-y-[0.8em]' : 'max-w-[48em] gap-y-[0.5em]')}>
        {slide.lots.map((l) => (
          <li key={l.sample.id} className="flex min-w-0 items-baseline gap-[0.6em]">
            <span className="grid h-[1.5em] w-[1.5em] shrink-0 place-items-center rounded-full bg-muted text-[0.8em] font-semibold tabular-nums">{l.sample.position}</span>
            <span className="min-w-0">
              <span className="block truncate">{lotTitle(l.sample, showLots, i.t)}</span>
              {showLots && lotFactsLine(i.locale, l.sample) && (
                <span className="mt-[0.1em] line-clamp-2 text-[0.62em] leading-snug text-muted-foreground">{lotFactsLine(i.locale, l.sample)}</span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function RankingSlide({ slide, report, showNames, showLots }: { slide: Extract<Slide, { kind: 'ranking' }>; report: CalibrationReport; showNames: boolean; showLots: boolean }) {
  const i = useI18n()
  const byId = new Map(report.lots.map((l) => [l.sample.id, l.sample] as const))
  // Across flights a lot's bar is its share of the most its flight could
  // give; within one, its points.
  const ranking = slide.overall
    ? overallRanking(report).map((r) => ({ ...r, size: r.share }))
    : (slide.flight === null ? report.ranking : report.ranking.filter((r) => r.flight === slide.flight)).map((r, k) => ({ ...r, size: r.points, place: k + 1 }))
  const voters = slide.flight === null ? report.voters : (report.flights.find((f) => f.flight === slide.flight)?.voters ?? 0)
  const top = Math.max(Number.EPSILON, ...ranking.map((r) => r.size))
  const title = slide.flight === null ? i.t('preferred_lots') : `${i.t('preferred_lots')} · ${i.t('flight_n', { n: slide.flight })}`
  const eyebrow = slide.overall ? `${i.t('all_flights')} · ${i.t('voters', { n: voters })}` : i.t('voters', { n: voters })
  return (
    <>
      <SlideHeader eyebrow={eyebrow} title={title} facts={slide.overall && ranking.length > 0 ? i.t('overall_hint') : undefined} />
      <Fit key={`${slide.key}:${showNames}:${showLots}:${i.locale}`}>
        <div className={cn('grid gap-[3em]', slide.comments ? 'grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]' : 'max-w-[44em] grid-cols-1')}>
          {ranking.length === 0 ? (
            <p className="text-muted-foreground">{i.t('no_rankings')}</p>
          ) : (
            <ol className="space-y-[0.9em]">
              {ranking.map((r) => {
                const sample = byId.get(r.sample_id)
                if (!sample) return null
                return (
                  <li key={r.sample_id} className="grid grid-cols-[2em_minmax(0,1fr)] items-start gap-[0.8em]">
                    <span className={cn('grid h-[1.6em] w-[1.6em] place-items-center rounded-full text-[0.9em] font-semibold', r.place === 1 ? 'bg-[var(--cal-bar)] text-white' : 'bg-muted')}>{r.place}</span>
                    <div className="min-w-0">
                      <div className="flex items-baseline justify-between gap-[1em]">
                        {/* the lot's details beside its name, or under it when a long name leaves no room */}
                        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-[0.6em]">
                          <span className="max-w-full truncate text-[1.05em] font-semibold">{lotTitle(sample, showLots, i.t)}</span>
                          {showLots && lotFactsLine(i.locale, sample) && <span className="min-w-[min(100%,16em)] flex-1 basis-0 truncate text-[0.7em] text-muted-foreground">{lotFactsLine(i.locale, sample)}</span>}
                        </span>
                        <span className="shrink-0 text-[0.7em] tabular-nums text-muted-foreground">
                          {slide.overall
                            ? [`${Math.round(r.size * 100)}%`, i.t('flight_n', { n: r.flight })].join(' · ')
                            : `${r.points} ${i.t('points')}`}
                          {r.first_votes > 0 && ` · ${r.first_votes} ${i.t('first_choice')}`}
                        </span>
                      </div>
                      <div className="mt-[0.3em] h-[0.35em] rounded-r-[4px] bg-[var(--cal-bar)]" style={{ width: `${(r.size / top) * 100}%`, minWidth: 4 }} />
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
          {slide.comments && (
            <section>
              <h3 className={cn(heading, 'mb-[0.8em]')}>{i.t('ranking_comments')}</h3>
              {report.ranking_notes.length === 0 ? (
                <p className="text-muted-foreground">{i.t('no_notes')}</p>
              ) : (
                report.ranking_notes.map((n) => <Note key={n.participant_id} note={n} showNames={showNames} />)
              )}
            </section>
          )}
        </div>
      </Fit>
    </>
  )
}

/* ---------- the close ---------- */

/**
 * Every lot on a row: a dot a cupper's total, the table's average a bar, the
 * Wolthers reference a diamond, and the average with how far apart the
 * cuppers were. Lots by flight when there are several.
 */
function ScoresSlide({ report, showLots }: { report: CalibrationReport; showLots: boolean }) {
  const i = useI18n()
  const st = report.standings!
  const byId = new Map(report.lots.map((l) => [l.sample.id, l.sample] as const))
  const domain = niceDomain(st.lots.flatMap((l) => l.values.map((v) => v.v)), st.total_range)
  const at = (v: number) => `${((v - domain[0]) / (domain[1] - domain[0])) * 100}%`
  const marks = ticks(domain)
  const flights = flightsOf(report.lots.map((l) => l.sample))
  const groups = flights.length > 1
    ? flights.map((f) => ({ flight: f as number | null, lots: st.lots.filter((l) => byId.get(l.sample_id) && flightOf(byId.get(l.sample_id)!) === f) }))
    : [{ flight: null, lots: st.lots }]
  const hasRef = st.lots.some((l) => l.ref !== null)
  const cols = 'grid grid-cols-[16em_minmax(0,1fr)_5.5em] gap-x-[1.2em]'
  const label = (id: string) => {
    const smp = byId.get(id)
    if (!smp) return ''
    return showLots && smp.name ? `${smp.position}. ${smp.name}` : i.t('sample_n', { n: smp.position })
  }
  const grid = marks.map((v) => <span key={v} className="absolute inset-y-0 w-px bg-foreground/10" style={{ left: at(v) }} aria-hidden />)
  return (
    <>
      <SlideHeader eyebrow={i.t('samples_count', { n: st.lots.length })} title={i.t('scores_by_sample')} facts={i.t('scores_by_sample_hint', { max: i.num(st.total_range.max) })} />
      <Fit key={`scores:${showLots}:${i.locale}`} min={0.55}>
        <div className={cn(cols, 'mb-[0.3em]')}>
          <span />
          <div className="relative h-[1.2em] text-[0.62em] tabular-nums text-muted-foreground">
            {marks.map((v) => <span key={v} className="absolute -translate-x-1/2" style={{ left: at(v) }}>{i.num(v, 1)}</span>)}
          </div>
          <span />
        </div>
        {groups.map((g) => (
          <Fragment key={g.flight ?? 0}>
            {g.flight !== null && <p className={cn(heading, 'mb-[0.2em] mt-[0.7em]')}>{i.t('flight_n', { n: g.flight })}</p>}
            {g.lots.map((l) => {
              const avg = quarter(l.mean)
              const ref = quarter(l.ref)
              return (
                <div key={l.sample_id} className={cn(cols, 'items-center')}>
                  <span className="truncate text-[0.85em]">{label(l.sample_id)}</span>
                  <div className="relative h-[1.9em]">
                    {grid}
                    {l.min !== null && l.max !== null && (
                      <span className="absolute top-1/2 h-[0.12em] -translate-y-1/2 rounded-full bg-foreground/20" style={{ left: at(l.min), width: `calc(${at(l.max)} - ${at(l.min)})` }} />
                    )}
                    {l.values.map((v, k) => (
                      <span
                        key={v.by}
                        className="absolute h-[0.62em] w-[0.62em] -translate-x-1/2 -translate-y-1/2 rounded-full border-[0.08em] border-background bg-[var(--cal-dot)]"
                        style={{ left: at(v.v), top: `calc(50% + ${((k % 5) - 2) * 0.14}em)` }}
                      />
                    ))}
                    {avg !== null && <span className="absolute top-1/2 h-[1.3em] w-[0.18em] -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground" style={{ left: at(avg) }} />}
                    {ref !== null && (
                      <span className="absolute top-1/2 h-[0.62em] w-[0.62em] -translate-x-1/2 -translate-y-1/2 rotate-45 border-[0.08em] border-background bg-[var(--cal-ref)]" style={{ left: at(ref) }} />
                    )}
                  </div>
                  <span className="text-[0.85em] tabular-nums">
                    <span className="font-semibold">{i.num(avg)}</span>
                    {l.sd !== null && <span className="text-[0.8em] text-muted-foreground"> ±{i.num(l.sd, 1)}</span>}
                  </span>
                </div>
              )
            })}
          </Fragment>
        ))}
        <div className="mt-[0.8em] flex flex-wrap gap-x-[1.4em] gap-y-[0.3em] text-[0.62em] text-muted-foreground">
          <span className="inline-flex items-center gap-[0.5em]"><span className="h-[0.9em] w-[0.9em] rounded-full bg-[var(--cal-dot)]" />{i.t('cuppers')}</span>
          <span className="inline-flex items-center gap-[0.5em]"><span className="h-[1.3em] w-[0.25em] rounded-full bg-foreground" />{i.t('table_average')}</span>
          {hasRef && <span className="inline-flex items-center gap-[0.5em]"><span className="h-[0.8em] w-[0.8em] rotate-45 bg-[var(--cal-ref)]" />{i.t('wolthers_reference')}</span>}
        </div>
      </Fit>
    </>
  )
}

/**
 * How far each cupper sat from the others, attribute by attribute, closest
 * first. Names off: their company, with a letter when it sat several.
 */
function CuppersSlide({ report, showNames }: { report: CalibrationReport; showNames: boolean }) {
  const i = useI18n()
  const st = report.standings!
  const rows = cupperRows(report.people, st.cuppers)
  const letters = cupperLetters(rows.map((r) => r.p))
  const named = showNames && rows.some((r) => r.p.name)
  const hasRef = rows.some((r) => r.s.host_abs_dev !== null)
  const top = Math.max(0.5, ...rows.map((r) => r.s.mean_abs_dev ?? 0))
  const who = (p: (typeof rows)[number]['p']) => {
    if (named && p.name) return p.name
    const l = letters.get(p.id)
    return `${p.company ?? i.t('cupper')}${l ? ` · ${l}` : ''}`
  }
  const th = 'px-[0.6em] pb-[0.5em] font-medium'
  return (
    <>
      <SlideHeader eyebrow={i.t('report_cuppers', { n: rows.length })} title={i.t('calibration_by_cupper')} facts={i.t('calibration_by_cupper_hint')} />
      <Fit key={`cuppers:${showNames}:${i.locale}`} min={0.55}>
        <table className="w-full text-[0.82em] tabular-nums">
          <thead className="text-left text-[0.72em] text-muted-foreground">
            <tr>
              <th className={cn(th, 'pl-0')}>{i.t('cupper')}</th>
              {named && <th className={th}>{i.t('company')}</th>}
              <th className={th}>{i.t('lots')}</th>
              <th className={cn(th, 'w-[24%]')}>{i.t('distance_short')}</th>
              <th className={th}>{i.t('bias')}</th>
              <th className={th}>{i.t('furthest_on')}</th>
              {hasRef && <th className={th}>{i.t('from_reference')}</th>}
              <th className={th}>{i.t('cups_flagged')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, s }) => {
              const gap = furthestOn(s)
              return (
                <tr key={p.id} className="border-t border-border">
                  <td className="whitespace-nowrap py-[0.45em] pr-[0.6em] font-medium">
                    {who(p)}
                    {/* the reference's diamond, as on the scores */}
                    {p.is_host && <span className="ml-[0.5em] inline-block h-[0.55em] w-[0.55em] rotate-45 bg-[var(--cal-ref)] align-middle" aria-label={i.t('wolthers_reference')} />}
                    {p.is_me && <span className="ml-[0.5em] rounded-full bg-[var(--cal-you)]/15 px-[0.5em] text-[0.65em] font-semibold uppercase text-[var(--cal-you)]">{i.t('you')}</span>}
                  </td>
                  {named && <td className="whitespace-nowrap px-[0.6em] text-muted-foreground">{p.company ?? '–'}</td>}
                  <td className="px-[0.6em]">{s.scored}</td>
                  <td className="px-[0.6em]">
                    <span className="flex items-center gap-[0.6em]">
                      <span className="h-[0.45em] rounded-r-[4px] bg-[var(--cal-bar)]" style={{ width: `${((s.mean_abs_dev ?? 0) / top) * 80}%`, minWidth: 2 }} />
                      <span>{i.num(s.mean_abs_dev, 2)}</span>
                    </span>
                  </td>
                  <td className="px-[0.6em]">{s.bias === null ? '–' : signed(s.bias, (n) => i.num(n))}</td>
                  <td className="whitespace-nowrap px-[0.6em]">{gap ? <>{i.form(gap.attribute)} <span className="text-muted-foreground">{signed(gap.bias, (n) => i.num(n))}</span></> : '–'}</td>
                  {hasRef && <td className="px-[0.6em]">{s.host_abs_dev === null ? '–' : i.num(s.host_abs_dev, 2)}</td>}
                  <td className="px-[0.6em]">{s.cups_flagged}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rows.some((r) => r.p.is_host) && (
          <p className="mt-[0.8em] inline-flex items-center gap-[0.5em] text-[0.62em] text-muted-foreground">
            <span className="h-[0.8em] w-[0.8em] rotate-45 bg-[var(--cal-ref)]" />
            {i.t('wolthers_reference')}
          </p>
        )}
      </Fit>
    </>
  )
}
