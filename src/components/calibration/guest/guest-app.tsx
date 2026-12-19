'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, Check, ListOrdered, Coffee, Lock, UserPlus, UserRound } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { currentFlight, flightOf, flightsOf, isLocked, keepLockedOrder, orderWithin, replaceFlightOrder } from '@/lib/calibration/flights'
import { computeTotal, isComplete } from '@/lib/calibration/forms'
import { LOCALE_TAGS, type Locale } from '@/lib/calibration/i18n'
import type { Results } from '@/lib/calibration/stats'
import type { CalibrationForm, CompanyRole, CupLayout, DefectKind, Participant, ScoreInput, ScoreRow, SessionStatus } from '@/lib/calibration/types'
import { findTableCompany } from '@/lib/calibration/table-companies'
import { isValidEmail } from '@/lib/html'
import { cn } from '@/lib/utils'
import { CalibrationI18nProvider, makeI18n, useI18n, type CalibrationI18n } from '../i18n-context'
import { DownloadReportButton } from '../download-report'
import { SampleTabs } from '../sample-tabs'
import { ResultsView } from '../results/results-view'
import { AccountPanel } from './account-panel'
import { CompanyField } from './company-field'
import { EmailReport, useReportMail } from './email-report'
import { FlightPills } from './flight-pills'
import { RegisterCompanyDialog } from './register-company'
import { ApiError, api, clearToken, getResultsEmail, getToken, initialLocale, rememberGuest, rememberedGuest, savedLocale, saveLocale, setResultsEmail, setToken } from './client'
import { RankingPanel, sampleTitle } from './ranking-panel'
import { SamplePanel, type GuestSample } from './sample-panel'
import { Brand, LanguageSelect, Notice, useWide } from './shell'

export interface GuestSessionView {
  code: string
  title: string
  session_date: string
  location: string | null
  status: SessionStatus
  blind: boolean
  cups_per_sample: number
  cup_layout: CupLayout
  default_locale: Locale
  form: CalibrationForm
  companies: { id: string; name: string; role: CompanyRole }[]
  /** The table agreed to share results: names and every cupper's scores. */
  share_results: boolean
  /** The flight on the table; the lots sent are it and the ones before it. */
  active_flight?: number
  /** Flights staff have locked: their scores and ranking are final. */
  locked_flights?: number[]
}

interface GuestData {
  session: GuestSessionView
  samples: GuestSample[]
  me: Participant | null
  my_scores: ScoreRow[]
  account: { email: string } | null
  /** Who is at the table; only sent to a phone with a seat. */
  cuppers?: { id: string; name: string }[]
  /** Who is signed in to WAQC on this phone; only on the first look before joining. */
  viewer?: GuestViewer | null
  /** This device's token on a seat found again: signed in, and already at the table on another device. */
  token?: string | null
}

interface GuestResults {
  results: Results
  samples: GuestSample[]
  /** `name` only when the table agreed to share results. */
  participants: { id: string; name: string | null; company: string | null; is_host: boolean; is_me: boolean }[]
  me_id: string | null
}

type Tab = 'samples' | 'ranking' | 'results'
type SaveState = 'saving' | 'saved' | 'error'

const POLL_MS = 15_000
/** How long "Ana joined the session" stays up. */
const JOINED_MS = 4_000

/** The newcomers' names on one line: "Ana", "Ana, Bruno", "Ana, Bruno, Carla +2". */
function joinedText(i: CalibrationI18n, names: string[]): string {
  if (names.length === 1) return i.t('joined_one', { name: names[0] })
  const extra = names.length - 3
  return i.t('joined_many', { names: names.slice(0, 3).join(', ') + (extra > 0 ? ` +${extra}` : '') })
}
const SAVE_DELAY_MS = 600
const RETRY_MS = 4_000

const emptyScore = (form: CalibrationForm): ScoreInput => ({
  attributes: Object.fromEntries(form.attributes.map((a) => [a.attribute, null])),
  cup_defects: [],
  descriptors: [],
  notes: null,
  cooled_notes: null,
})

const toInput = (r: ScoreRow): ScoreInput => ({
  attributes: r.attributes,
  cup_defects: r.cup_defects,
  descriptors: r.descriptors,
  notes: r.notes,
  cooled_notes: r.cooled_notes ?? null,
})

const acceptsScores = (s: SessionStatus) => s === 'open' || s === 'revealed'
const revealed = (s: SessionStatus) => s === 'revealed' || s === 'closed'

export function GuestApp({ code, initialPosition }: { code: string; initialPosition: number | null }) {
  const [locale, setLocale] = useState<Locale>('en')
  const wide = useWide()
  const localeChosen = useRef(false)
  const i = useMemo(() => makeI18n(locale), [locale])

  const [data, setData] = useState<GuestData | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const tokenRef = useRef<string | null>(null)

  const [tab, setTab] = useState<Tab>('samples')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, ScoreInput>>({})
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({})
  const pending = useRef<Record<string, ScoreInput>>({})
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const seq = useRef<Record<string, number>>({})

  const [order, setOrder] = useState<string[]>([])
  const [note, setNote] = useState('')
  const rankingSeeded = useRef(false)
  const rankTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [results, setResults] = useState<GuestResults | null>(null)
  const [accountOpen, setAccountOpen] = useState(false)
  const [seenRevealed, setSeenRevealed] = useState(true)
  // Who was at the table at the last look, to say who has joined since
  const knownCuppers = useRef<Set<string> | null>(null)
  const [joined, setJoined] = useState<{ key: number; names: string[] } | null>(null)
  const [served, setServed] = useState<{ key: number; flight: number } | null>(null)
  const [rankFlight, setRankFlight] = useState<number | null>(null)
  const [viewer, setViewer] = useState<GuestViewer | null>(null)
  const viewerAsked = useRef(false)
  const [registerOpen, setRegisterOpen] = useState(false)

  // ---- language ----
  useEffect(() => {
    const s = savedLocale()
    if (s) {
      setLocale(s)
      localeChosen.current = true
    } else {
      setLocale(initialLocale())
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = LOCALE_TAGS[locale]
  }, [locale])

  const changeLocale = (l: Locale) => {
    setLocale(l)
    saveLocale(l)
    localeChosen.current = true
    if (data?.me) api(`/api/calibrate/${code}/me`, { method: 'PATCH', token: tokenRef.current, body: JSON.stringify({ locale: l }) }).catch(() => null)
  }

  useEffect(() => {
    if (!joined) return
    const t = setTimeout(() => setJoined(null), JOINED_MS)
    return () => clearTimeout(t)
  }, [joined])
  useEffect(() => {
    if (!served) return
    const t = setTimeout(() => setServed(null), JOINED_MS)
    return () => clearTimeout(t)
  }, [served])

  // ---- loading & polling ----
  const load = useCallback(async () => {
    try {
      const ask = !viewerAsked.current && !tokenRef.current
      const d = await api<GuestData>(`/api/calibrate/${code}${ask ? '?who=1' : ''}`, { token: tokenRef.current })
      if (d.token) {
        // Signed in and already at this table on another device: the same seat, here too.
        setToken(code, d.token)
        tokenRef.current = d.token
      }
      if (ask) {
        viewerAsked.current = true
        setViewer(d.viewer ?? null)
      }
      if (!d.me && tokenRef.current) {
        // the seat was removed by the host
        clearToken(code)
        tokenRef.current = null
      }
      if (!localeChosen.current) {
        localeChosen.current = true
        setLocale(d.me?.locale ?? initialLocale(d.session.default_locale))
      }
      setData((prev) => {
        if (prev && !revealed(prev.session.status) && revealed(d.session.status)) setSeenRevealed(false)
        return d
      })
      if (d.me && d.cuppers) {
        const seen = knownCuppers.current
        const fresh = seen ? d.cuppers.filter((c) => !seen.has(c.id) && c.id !== d.me?.id) : []
        if (fresh.length) setJoined({ key: Date.now(), names: fresh.map((c) => c.name) })
        knownCuppers.current = new Set(d.cuppers.map((c) => c.id))
      }
      const locked = d.session.locked_flights ?? []
      setDrafts((cur) => {
        let next = cur
        for (const s of d.samples) {
          const row = d.my_scores.find((r) => r.sample_id === s.id)
          if (isLocked(locked, s)) {
            // A locked flight's scores are final: the phone shows what was saved.
            const saved = row ? toInput(row) : undefined
            if (JSON.stringify(saved) === JSON.stringify(cur[s.id])) continue
            next = { ...next }
            if (saved) next[s.id] = saved
            else delete next[s.id]
            continue
          }
          if (cur[s.id]) continue
          if (row) next = { ...next, [s.id]: toInput(row) }
        }
        return next
      })
      if (d.me && !rankingSeeded.current) {
        rankingSeeded.current = true
        setOrder(d.me.preference_order)
        setNote(d.me.preference_note ?? '')
      } else if (d.me && locked.length) {
        // and its ranking is the one saved
        const saved = d.me.preference_order
        setOrder((cur) => {
          const next = keepLockedOrder(saved, cur, d.samples, locked)
          return next.join() === cur.join() ? cur : next
        })
      }
      setLoadError(false)
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true)
      else setLoadError((had) => had || !data)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  useEffect(() => {
    tokenRef.current = getToken(code)
    load()
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, POLL_MS)
    const onVis = () => {
      if (document.visibilityState === 'visible') load()
      else flushAll(true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, load])

  // ---- active sample ----
  const samples = useMemo(() => data?.samples ?? [], [data])
  // Flights: the one on the table first; the ones before it stay open to change.
  const flights = useMemo(() => flightsOf(samples), [samples])
  const onTable = currentFlight(samples, data?.session.active_flight)
  useEffect(() => {
    if (!samples.length) return
    if (activeId && samples.some((s) => s.id === activeId)) return
    const fromQr = initialPosition ? samples.find((s) => s.position === initialPosition) : undefined
    setActiveId((fromQr ?? samples.find((s) => flightOf(s) === onTable) ?? samples[0]).id)
  }, [samples, activeId, initialPosition, onTable])

  // The next flight served: say so and open its first lot.
  const seenFlight = useRef<number | null>(null)
  useEffect(() => {
    if (!data) return
    const before = seenFlight.current
    seenFlight.current = onTable
    if (before === null || before === onTable) return
    const first = samples.find((s) => flightOf(s) === onTable)
    if (first) setActiveId(first.id)
    setRankFlight(null)
    if (onTable > before) setServed({ key: Date.now(), flight: onTable })
  }, [data, onTable, samples])

  const active = samples.find((s) => s.id === activeId) ?? null
  useEffect(() => {
    if (!active) return
    const url = new URL(window.location.href)
    if (url.searchParams.get('s') !== String(active.position)) {
      url.searchParams.set('s', String(active.position))
      window.history.replaceState(null, '', url.toString())
    }
    document.getElementById(`cal-tab-${active.id}`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [active])

  // ---- saving scores ----
  const flush = useCallback(
    async (sampleId: string, keepalive = false) => {
      const body = pending.current[sampleId]
      if (!body) return
      clearTimeout(timers.current[sampleId])
      delete timers.current[sampleId]
      const n = (seq.current[sampleId] ?? 0) + 1
      seq.current[sampleId] = n
      setSaveState((s) => ({ ...s, [sampleId]: 'saving' }))
      try {
        await api(`/api/calibrate/${code}/scores/${sampleId}`, { method: 'PUT', token: tokenRef.current, body: JSON.stringify(body), keepalive })
        if (seq.current[sampleId] === n && pending.current[sampleId] === body) {
          delete pending.current[sampleId]
          setSaveState((s) => ({ ...s, [sampleId]: 'saved' }))
        }
      } catch (e) {
        if (seq.current[sampleId] !== n) return
        if (e instanceof ApiError && (e.status === 401 || e.status === 409 || e.status === 404)) {
          delete pending.current[sampleId]
          setSaveState((s) => ({ ...s, [sampleId]: 'error' }))
          load()
          return
        }
        setSaveState((s) => ({ ...s, [sampleId]: 'error' }))
        timers.current[sampleId] = setTimeout(() => flush(sampleId), RETRY_MS)
      }
    },
    [code, load],
  )

  const flushAll = (keepalive = false) => {
    for (const id of Object.keys(pending.current)) flush(id, keepalive)
  }

  const changeScore = (sampleId: string, next: ScoreInput) => {
    setDrafts((d) => ({ ...d, [sampleId]: next }))
    pending.current[sampleId] = next
    setSaveState((s) => ({ ...s, [sampleId]: 'saving' }))
    clearTimeout(timers.current[sampleId])
    timers.current[sampleId] = setTimeout(() => flush(sampleId), SAVE_DELAY_MS)
  }

  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (Object.keys(pending.current).length) {
        flushAll(true)
        e.preventDefault()
      }
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- ranking ----
  const saveRanking = (nextOrder: string[], nextNote: string) => {
    if (rankTimer.current) clearTimeout(rankTimer.current)
    rankTimer.current = setTimeout(() => {
      api(`/api/calibrate/${code}/me`, {
        method: 'PATCH',
        token: tokenRef.current,
        body: JSON.stringify({ preference_order: nextOrder, preference_note: nextNote }),
      }).catch(() => null)
    }, SAVE_DELAY_MS)
  }

  // ---- results ----
  const status = data?.session.status
  const showResults = !!status && revealed(status)
  const loadResults = useCallback(async () => {
    try {
      setResults(await api<GuestResults>(`/api/calibrate/${code}/results`, { token: tokenRef.current }))
    } catch {
      /* keeps the last good results */
    }
  }, [code])
  useEffect(() => {
    if (tab === 'results' && showResults) {
      loadResults()
      setSeenRevealed(true)
      const id = setInterval(() => document.visibilityState === 'visible' && loadResults(), POLL_MS)
      return () => clearInterval(id)
    }
  }, [tab, showResults, loadResults])

  // ---- the report by email ----
  const currentToken = useCallback(() => tokenRef.current, [])
  const { mail, send: sendReport } = useReportMail(code, currentToken, locale, showResults && !!data?.me)

  // ---- join ----
  const join = async (body: JoinBody, email: string | null) => {
    const res = await api<{ token: string; me: Participant }>(`/api/calibrate/${code}/join`, {
      method: 'POST',
      body: JSON.stringify({ ...body, locale }),
    })
    setToken(code, res.token)
    if (email) setResultsEmail(code, email)
    tokenRef.current = res.token
    await load()
  }

  // Defects this cupper added on any lot (only those carry a kind), offered on every lot
  const addedDefects = useMemo(() => {
    const out = new Map<string, DefectKind>()
    for (const d of Object.values(drafts)) for (const m of d.cup_defects) if (m.kind && !out.has(m.defect)) out.set(m.defect, m.kind)
    return [...out].map(([name, kind]) => ({ name, kind }))
  }, [drafts])

  // ---- render ----
  const form = data?.session.form
  const me = data?.me ?? null
  const readOnly = !me || !status || !acceptsScores(status)
  const lockedFlights = data?.session.locked_flights ?? []
  const several = flights.length > 1
  // The flight open on the score page: the active lot's
  const viewing = active ? flightOf(active) : onTable
  const tabbed = several ? samples.filter((s) => flightOf(s) === viewing) : samples
  const done = form ? tabbed.filter((s) => drafts[s.id] && isComplete(form, drafts[s.id].attributes)).length : 0
  const openFlight = (f: number) => {
    const lots = samples.filter((s) => flightOf(s) === f)
    const next = lots.find((s) => !(form && drafts[s.id] && isComplete(form, drafts[s.id].attributes))) ?? lots[0]
    if (next) setActiveId(next.id)
    window.scrollTo({ top: 0 })
  }

  let body: React.ReactNode
  // A sample is open: its cup drawer is pinned above the tab bar
  let docked = false
  const joining = !notFound && !!data && !me && !!status && acceptsScores(status)
  if (notFound) body = <Notice body={i.t('session_not_found')} />
  else if (!data) {
    body = loadError ? (
      <Notice body={i.t('error_generic')} action={<button type="button" onClick={() => load()} className="h-11 rounded-full bg-foreground px-5 text-[14px] font-medium text-background">{i.t('try_again')}</button>} />
    ) : (
      <p className="mt-16 text-center text-[14px] text-muted-foreground">{i.t('loading')}</p>
    )
  } else if (status === 'draft') body = <Notice title={data.session.title} body={i.t('session_draft')} />
  else if (joining) body = <JoinForm session={data.session} viewer={viewer} code={code} onJoin={join} onRegister={() => setRegisterOpen(true)} />
  else if (!me) {
    // closed, never joined on this phone: the results are still public
    body = (
      <div className="space-y-3">
        <Notice body={i.t('session_closed')} />
        <ResultsTab results={results} form={data.session.form} layout={data.session.cup_layout} shared={data.session.share_results} myScores={[]} onLoad={loadResults} />
      </div>
    )
  } else if (tab === 'ranking') {
    // Each flight ranked on its own; the others keep their order.
    const ranking = several ? (rankFlight !== null && flights.includes(rankFlight) ? rankFlight : onTable) : null
    const lots = ranking === null ? samples : samples.filter((s) => flightOf(s) === ranking)
    const ids = lots.map((s) => s.id)
    const rankLocked = lockedFlights.includes(ranking ?? flights[0])
    body = (
      <div className="space-y-4">
        {ranking !== null && <FlightPills flights={flights} onTable={onTable} locked={lockedFlights} value={ranking} onSelect={setRankFlight} />}
        {rankLocked && !readOnly && <LockedNote text={i.t('ranking_locked')} />}
        <RankingPanel
          key={ranking ?? 0}
          samples={lots}
          order={ranking === null ? order : orderWithin(order, ids)}
          note={note}
          readOnly={readOnly || rankLocked}
          onChange={(o) => {
            const next = ranking === null ? o : replaceFlightOrder(order, ids, o)
            setOrder(next)
            saveRanking(next, note)
          }}
          onNote={(n) => {
            setNote(n)
            saveRanking(order, n)
          }}
        />
        <section className="py-2">
          <AccountPanel account={data.account} code={code} onSignedOut={() => load()} />
        </section>
      </div>
    )
  } else if (tab === 'results' && showResults) {
    const myScores: ScoreRow[] = samples
      .filter((s) => drafts[s.id])
      .map((s) => ({ ...drafts[s.id], sample_id: s.id, participant_id: me.id, total: computeTotal(data.session.form, drafts[s.id].attributes) }))
    body = (
      <div className="space-y-3">
        <DownloadReportButton
          url={`/api/calibrate/${code}/report?lang=${locale}`}
          token={() => getToken(code)}
          label={i.t('download_report')}
          busyLabel={i.t('preparing_report')}
          errorLabel={i.t('error_generic')}
          fallbackName={`calibration-report-${locale}.pdf`}
        />
        <EmailReport mail={mail} onSend={sendReport} />
        <ResultsTab results={results} form={data.session.form} layout={data.session.cup_layout} shared={data.session.share_results} myScores={myScores} onLoad={loadResults} />
        {!data.account && (
          <section className="py-2">
            <AccountPanel account={null} code={code} />
          </section>
        )}
      </div>
    )
  } else if (active && form) {
    const st = saveState[active.id]
    const locked = isLocked(lockedFlights, active)
    docked = true
    body = (
      <div className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            {active.hidden && <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{i.t('blind_sample')}</p>}
            <h2 className="truncate text-[22px] font-semibold leading-tight">{sampleTitle(active, i.t)}</h2>
          </div>
          <span className={cn('shrink-0 text-[12px]', st === 'error' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')} aria-live="polite">
            {readOnly ? i.t('read_only') : locked ? '' : st === 'saving' ? i.t('saving') : st === 'error' ? i.t('save_failed') : st === 'saved' ? i.t('saved') : ''}
          </span>
        </div>
        {locked && !readOnly && <LockedNote text={i.t('flight_locked', { n: flightOf(active) })} />}
        <SamplePanel
          key={active.id}
          sample={active}
          form={form}
          cups={data.session.cups_per_sample}
          layout={data.session.cup_layout}
          value={drafts[active.id] ?? emptyScore(form)}
          onChange={(v) => changeScore(active.id, v)}
          readOnly={readOnly || locked}
          wide={wide}
          addedDefects={addedDefects}
        />
      </div>
    )
  } else {
    body = <Notice body={i.t('no_scores')} />
  }

  const inSession = !!data && !!me && status !== 'draft'
  // The score page takes the desktop's width; ranking and results read best narrower
  const wideMain = wide && docked

  return (
    <CalibrationI18nProvider locale={locale}>
      <div
        className="min-h-dvh bg-background text-foreground"
        style={{ '--cal-dock': inSession && !wide ? 'calc(60px + env(safe-area-inset-bottom))' : '0px' } as React.CSSProperties}
      >
        <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[max(10px,env(safe-area-inset-top))] z-40 flex justify-center px-4">
          {joined && (
            <p key={joined.key} className="flex items-center gap-1.5 rounded-full bg-foreground px-3.5 py-1.5 text-[13px] font-medium text-background shadow-md animate-in fade-in slide-in-from-top-2 duration-300">
              <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {joinedText(i, joined.names)}
            </p>
          )}
          {served && !joined && (
            <p key={served.key} className="flex items-center gap-1.5 rounded-full bg-[#556b2f] px-3.5 py-1.5 text-[13px] font-medium text-white shadow-md animate-in fade-in slide-in-from-top-2 duration-300">
              <Coffee className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {i.t('flight_served', { n: served.flight })}
            </p>
          )}
        </div>

        <header className="sticky top-0 z-20 border-b-[0.5px] border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className={cn('mx-auto flex items-center gap-2 px-4 pt-[max(10px,env(safe-area-inset-top))] pb-2', wide ? 'max-w-[1000px] gap-4 px-6' : 'max-w-[760px]')}>
            <Brand />
            <div className="min-w-0 flex-1">
              {data && !joining && (
                <p className="flex min-w-0 items-baseline gap-1.5">
                  <span className="line-clamp-2 text-[15px] font-bold leading-tight text-[#333333] dark:text-foreground">{data.session.title}</span>
                  {inSession && form && (
                    <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                      <span aria-hidden>{done}/{tabbed.length}</span>
                      <span className="sr-only">{i.t('progress', { done, total: tabbed.length })}</span>
                    </span>
                  )}
                </p>
              )}
            </div>
            {wide && inSession && (
              <nav aria-label={i.t('tab_samples')} className="flex shrink-0 items-center gap-1 rounded-full bg-muted p-1">
                <TopTab on={tab === 'samples'} onClick={() => setTab('samples')} icon={<Coffee className="h-4 w-4" />} label={i.t('tab_samples')} />
                <TopTab on={tab === 'ranking'} onClick={() => setTab('ranking')} icon={<ListOrdered className="h-4 w-4" />} label={i.t('tab_ranking')} />
                {showResults && <TopTab on={tab === 'results'} onClick={() => setTab('results')} icon={<BarChart3 className="h-4 w-4" />} label={i.t('tab_results')} dot={!seenRevealed} />}
              </nav>
            )}
            <LanguageSelect value={locale} onChange={changeLocale} />
            {inSession && (
              <button type="button" onClick={() => setAccountOpen(true)} aria-label={i.t('account_title')} className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full border-[0.5px] border-border bg-card">
                <UserRound className="h-4 w-4" />
                {data?.account && <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-[var(--cal-ref)] ring-2 ring-background" />}
              </button>
            )}
          </div>
          {inSession && tab === 'samples' && several && form && (
            <div className={cn('pt-1', wide ? 'mx-auto max-w-[1000px] px-6' : 'mx-auto max-w-[760px] px-4')}>
              <FlightPills flights={flights} onTable={onTable} locked={lockedFlights} value={viewing} onSelect={openFlight} />
            </div>
          )}
          {inSession && tab === 'samples' && samples.length > 0 && form && activeId && (
            <SampleTabs
              label={i.t('tab_samples')}
              idPrefix="cal-tab-"
              active={activeId}
              onSelect={(id) => { setActiveId(id); window.scrollTo({ top: 0 }) }}
              fill={!wide}
              className="border-b-0"
              innerClassName={wide ? 'mx-auto max-w-[1000px] px-4' : 'mx-auto max-w-[760px] px-1'}
              tabs={tabbed.map((s) => ({
                id: s.id,
                number: s.position,
                done: !!drafts[s.id] && isComplete(form, drafts[s.id].attributes),
                doneLabel: i.t('saved'),
              }))}
            />
          )}
        </header>

        {status === 'closed' && me && (
          <div className={cn('mx-auto px-4 pt-3', wideMain ? 'max-w-[1000px] px-6' : 'max-w-[760px]')}>
            <p className="rounded-[12px] bg-muted px-3 py-2 text-[13px] text-muted-foreground">{i.t('session_closed')}</p>
          </div>
        )}

        <main
          className={cn(
            'mx-auto px-4 pt-4',
            wideMain ? 'max-w-[1000px] px-6 pt-6' : 'max-w-[760px]',
            wide || !inSession ? 'pb-12' : docked ? 'pb-[calc(140px+env(safe-area-inset-bottom))]' : 'pb-[calc(88px+env(safe-area-inset-bottom))]',
          )}
        >
          {body}
        </main>

        {inSession && !wide && (
          <nav className="fixed inset-x-0 bottom-0 z-20 border-t-[0.5px] border-border bg-background pb-[env(safe-area-inset-bottom)]">
            <div className="mx-auto grid max-w-[760px]" style={{ gridTemplateColumns: `repeat(${showResults ? 3 : 2}, minmax(0, 1fr))` }}>
              <TabButton on={tab === 'samples'} onClick={() => setTab('samples')} icon={<Coffee className="h-5 w-5" />} label={i.t('tab_samples')} />
              <TabButton on={tab === 'ranking'} onClick={() => setTab('ranking')} icon={<ListOrdered className="h-5 w-5" />} label={i.t('tab_ranking')} />
              {showResults && <TabButton on={tab === 'results'} onClick={() => setTab('results')} icon={<BarChart3 className="h-5 w-5" />} label={i.t('tab_results')} dot={!seenRevealed} />}
            </div>
          </nav>
        )}

        <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
          <DialogContent className="bottom-0 top-auto w-full max-w-none translate-y-0 rounded-b-none rounded-t-[20px] p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:bottom-auto sm:top-[50%] sm:w-[95vw] sm:max-w-md sm:translate-y-[-50%] sm:rounded-[20px]">
            <DialogTitle className="text-[16px] font-semibold">{me?.display_name ?? i.t('account_title')}</DialogTitle>
            <DialogDescription className="text-[13px] text-muted-foreground">{me?.company_name ?? ''}</DialogDescription>
            <AccountPanel account={data?.account ?? null} code={code} onSignedOut={() => { setAccountOpen(false); load() }} />
            {me && !me.is_host && (
              <button type="button" onClick={() => { setAccountOpen(false); setRegisterOpen(true) }} className="mt-1 text-left text-[13px] font-medium underline decoration-dotted underline-offset-4">
                {i.t('register_company')}
              </button>
            )}
          </DialogContent>
        </Dialog>

        <RegisterCompanyDialog
          open={registerOpen}
          onOpenChange={setRegisterOpen}
          code={code}
          token={currentToken}
          prefill={{ company: me?.company_name ?? '', name: me?.display_name ?? '', email: getResultsEmail(code)?.email ?? data?.account?.email ?? '' }}
        />
      </div>
    </CalibrationI18nProvider>
  )
}

/** A tab of the desktop header, in place of the phone's bottom bar. */
function TopTab({ on, onClick, icon, label, dot }: { on: boolean; onClick: () => void; icon: React.ReactNode; label: string; dot?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={on ? 'page' : undefined}
      className={cn('relative flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors', on ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
    >
      {icon}
      <span>{label}</span>
      {dot && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[var(--cal-you)]" />}
    </button>
  )
}

function TabButton({ on, onClick, icon, label, dot }: { on: boolean; onClick: () => void; icon: React.ReactNode; label: string; dot?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-current={on ? 'page' : undefined} className={cn('relative flex h-[60px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium', on ? 'text-foreground' : 'text-muted-foreground')}>
      {icon}
      <span>{label}</span>
      {dot && <span className="absolute right-[calc(50%-18px)] top-2.5 h-2 w-2 rounded-full bg-[var(--cal-you)]" />}
    </button>
  )
}

function ResultsTab({ results, form, layout, shared, myScores, onLoad }: { results: GuestResults | null; form: CalibrationForm; layout: CupLayout; shared: boolean; myScores: ScoreRow[]; onLoad: () => void }) {
  const i = useI18n()
  useEffect(() => {
    if (!results) onLoad()
  }, [results, onLoad])
  if (!results) return <p className="mt-10 text-center text-[14px] text-muted-foreground">{i.t('loading')}</p>
  return (
    <ResultsView
      mode="guest"
      results={results.results}
      form={form}
      layout={layout}
      samples={results.samples.map((s) => ({ id: s.id, position: s.position, name: s.name, hidden: s.hidden, grading: s.grading }))}
      people={results.participants.map((p) => ({ id: p.id, name: p.name ?? null, company: p.company, is_host: p.is_host, is_me: p.is_me }))}
      myScores={myScores}
      shared={shared}
    />
  )
}

/** Who is signed in to WAQC on this phone, as the join form shows it. */
export interface GuestViewer {
  kind: 'staff' | 'portal'
  name: string | null
  companies: string[]
  /** A Wolthers cupper: their scores are the reference. */
  reference: boolean
}

export interface JoinBody {
  display_name: string
  session_company_id?: string
  company_name?: string
  /** The seat the server offered as this person's: take it on this phone. */
  rejoin?: string
  /** Someone else with the same name and company: a seat of their own. */
  new_seat?: boolean
}

/** A seat with this name and company, offered back to a guest on a new phone. */
interface FoundSeat {
  id: string
  name: string
  company: string | null
  scored: number
}

/** Join: a name, the company (required; a typed one joins the list), an optional email for the results, and in. */
function JoinForm({ session, viewer, code, onJoin, onRegister }: {
  session: GuestSessionView
  viewer: GuestViewer | null
  code: string
  onJoin: (b: JoinBody, email: string | null) => Promise<void>
  onRegister: () => void
}) {
  const i = useI18n()
  // Signed in: their own name and company. Otherwise whoever cupped on this phone last.
  const [last] = useState(() => (viewer ? null : rememberedGuest()))
  const viewerCompany = viewer?.companies[0] ?? last?.company ?? ''
  const [name, setName] = useState(viewer?.name ?? last?.name ?? '')
  // One field: a company already at the table is picked by name, anything else is added
  const [company, setCompany] = useState(() => (viewerCompany && findTableCompany(session.companies, viewerCompany)?.name) || viewerCompany)
  const [found, setFound] = useState<FoundSeat | null>(null)
  const [email, setEmail] = useState(() => getResultsEmail(code)?.email ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A field changed: the last error no longer applies.
  const edit = (set: (v: string) => void, v: string) => {
    set(v)
    setError(null)
    setFound(null)
  }

  const send = async (extra: Pick<JoinBody, 'rejoin' | 'new_seat'> = {}) => {
    const typed = company.replace(/\s+/g, ' ').trim()
    const listed = typed ? findTableCompany(session.companies, typed) : undefined
    const mail = email.trim()
    if (!name.trim()) return setError(i.t('name_required'))
    if (!typed) return setError(i.t('company_required'))
    if (mail && !isValidEmail(mail)) return setError(i.t('invalid_email'))
    setBusy(true)
    setError(null)
    try {
      await onJoin({ ...(listed ? { display_name: name.trim(), session_company_id: listed.id } : { display_name: name.trim(), company_name: typed }), ...extra }, mail || null)
      if (!viewer) rememberGuest(name.trim(), listed?.name ?? typed)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'seat_exists' && err.data.seat && typeof err.data.seat === 'object') {
        // Same name and company already at the table: ask before taking that seat.
        setFound(err.data.seat as FoundSeat)
        setBusy(false)
        return
      }
      const code = err instanceof ApiError ? err.code : ''
      setError(
        code === 'name_required' ? i.t('name_required')
          : code === 'company_required' ? i.t('company_required')
            : code === 'not_open' ? i.t('session_draft')
              : i.t('error_generic'),
      )
      setBusy(false)
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    void send()
  }

  const field = 'h-12 w-full rounded-[12px] border-[0.5px] border-border bg-background px-3.5 text-[16px] outline-none focus:ring-2 focus:ring-[var(--cal-you)]/40'
  const link = 'text-[13px] font-medium text-foreground underline decoration-dotted underline-offset-4'

  return (
    <form onSubmit={submit} className="mx-auto mt-4 max-w-md space-y-4" noValidate>
      <div>
        <p className="text-[12px] font-medium uppercase tracking-wide text-muted-foreground">{i.t('calibration')}</p>
        <h1 className="text-[22px] font-semibold leading-tight">{session.title}</h1>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          {new Date(`${session.session_date}T12:00:00`).toLocaleDateString(LOCALE_TAGS[i.locale], { day: 'numeric', month: 'long', year: 'numeric' })}
          {session.location && ` · ${session.location}`}
        </p>
      </div>
      {viewer ? (
        <div className="rounded-[12px] border-[0.5px] border-border bg-card px-3.5 py-2.5 text-[14px]">
          <p>{i.t('signed_in_name', { name: [viewer.name, viewerCompany].filter(Boolean).join(', ') })}</p>
          {viewer.reference && <p className="text-[13px] text-muted-foreground">{i.t('reference_note')}</p>}
        </div>
      ) : (
        <p className="text-[14px]">{i.t('join_intro')}</p>
      )}
      <label className="block space-y-1.5">
        <span className="text-[13px] font-medium">{i.t('your_name')}</span>
        <input autoComplete="name" value={name} onChange={(e) => edit(setName, e.target.value)} maxLength={80} className={field} />
      </label>
      <CompanyField companies={session.companies} value={company} onChange={(v) => edit(setCompany, v)} className={field} />
      <label className="block space-y-1.5">
        <span className="text-[13px] font-medium">{i.t('results_email')}</span>
        <input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => edit(setEmail, e.target.value)} maxLength={254} className={field} />
        <span className="block text-[12px] text-muted-foreground">{i.t('results_email_hint')}</span>
      </label>
      {error && <p className="text-[13px] text-red-600 dark:text-red-400" role="alert">{error}</p>}
      {found ? (
        <div className="space-y-3 rounded-[12px] border-[0.5px] border-border bg-card px-3.5 py-3 text-[14px]" role="alert">
          <p className="font-semibold">{i.t('seat_found_title', { name: found.name })}</p>
          <p>{i.t(found.scored > 0 ? 'seat_found_scored' : 'seat_found', { who: found.company ? `${found.name} (${found.company})` : found.name })}</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void send({ rejoin: found.id })} className="h-11 flex-1 rounded-full bg-foreground text-[14px] font-medium text-background disabled:opacity-60">
              {busy ? i.t('joining') : i.t('seat_its_me')}
            </button>
            <button type="button" disabled={busy} onClick={() => void send({ new_seat: true })} className="h-11 flex-1 rounded-full border-[0.5px] border-border text-[14px] font-medium disabled:opacity-60">
              {i.t('seat_someone_else')}
            </button>
          </div>
        </div>
      ) : (
        <button type="submit" disabled={busy} className="h-12 w-full rounded-full bg-foreground text-[15px] font-medium text-background disabled:opacity-60">
          {busy ? i.t('joining') : i.t('join')}
        </button>
      )}
      {!viewer && (
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-1">
          <a href={`/?next=${encodeURIComponent(`/calibrate/${code}`)}`} className={link}>{i.t('portal_sign_in')}</a>
          <button type="button" onClick={onRegister} className={link}>{i.t('register_company')}</button>
        </div>
      )}
    </form>
  )
}

/** A locked flight: what the guest sees is final. */
function LockedNote({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 rounded-[12px] bg-muted px-3 py-2 text-[13px] text-muted-foreground">
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {text}
    </p>
  )
}
