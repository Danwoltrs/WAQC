'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import QRCode from 'qrcode'
import {
  ChevronLeft, ChevronRight, Copy, ExternalLink, Maximize2, MoreHorizontal, Plus, Printer, Settings2, Trash2, UserMinus, Star, Presentation,
} from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import { scalesNote } from '@/lib/calibration/forms'
import { LOCALE_NAMES, LOCALES, type Locale } from '@/lib/calibration/i18n'
import { currentFlight, flightsOf, inFlight } from '@/lib/calibration/flights'
import type { CalibrationSample, LabelPhotoView, SessionStatus } from '@/lib/calibration/types'
import { CalibrationI18nProvider } from '../i18n-context'
import { ResultsView } from '../results/results-view'
import { guestUrl, staffApi, type SessionDetail, type StaffResults } from './api'
import { CardsDialog } from './cards-dialog'
import { CompanyRequests } from './company-requests'
import { LotList } from './lot-list'
import { GradingDialog, SampleDialog, emptySampleText, type SampleText } from './sample-dialogs'
import { CUP_LAYOUT_LABEL, SessionFormDialog, sessionFormFrom } from './session-form-dialog'
import { StatusBadge } from './status'

const POLL_MS = 10_000

type Confirm = { title: string; body: string; action: string; destructive?: boolean; run: () => Promise<void>; cancel?: () => void }

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 90) return 'now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function SessionDetailView({ id: ref }: { id: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const [d, setD] = useState<SessionDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState('lots')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [cardsOpen, setCardsOpen] = useState(false)
  const [sampleEdit, setSampleEdit] = useState<{ sample: CalibrationSample | null } | null>(null)
  const [gradeFor, setGradeFor] = useState<CalibrationSample | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [photos, setPhotos] = useState<Record<string, LabelPhotoView[]>>({})

  // Reached by its title-and-date address or by its id; once loaded, the calls
  // go by the id (a rename can't break them) and the address bar shows the title.
  const idRef = useRef(ref)
  const slugRef = useRef<string | null>(null)
  const [sid, setSid] = useState<string | null>(null)
  const id = sid ?? ref
  useEffect(() => {
    // another session in the same page
    if (ref === idRef.current || ref === slugRef.current) return
    idRef.current = ref
    slugRef.current = null
    knownCuppers.current = null
    photosFor.current = null
    setSid(null)
    setD(null)
  }, [ref])

  // Who was at the table at the last look, to say who has joined since
  const knownCuppers = useRef<Set<string> | null>(null)
  const photosFor = useRef<string | null>(null)
  const loadPhotos = useCallback((sessionId: string = idRef.current) => {
    photosFor.current = sessionId
    return staffApi<{ photos: Record<string, LabelPhotoView[]> }>(`/api/calibration/sessions/${sessionId}/photos`)
      .then((r) => setPhotos(r.photos ?? {}))
      .catch(() => {})
  }, [])
  const load = useCallback(async () => {
    try {
      const next = await staffApi<SessionDetail>(`/api/calibration/sessions/${encodeURIComponent(idRef.current)}`)
      idRef.current = next.session.id
      setSid(next.session.id)
      if (next.slug) {
        slugRef.current = next.slug
        const path = `/calibration/${next.slug}`
        if (window.location.pathname !== path) window.history.replaceState(window.history.state, '', `${path}${window.location.search}${window.location.hash}`)
      }
      const seen = knownCuppers.current
      const fresh = seen ? next.participants.filter((p) => !seen.has(p.id)) : []
      if (fresh.length) toast({ title: `${fresh.map((p) => p.display_name).join(', ')} joined the session` })
      knownCuppers.current = new Set(next.participants.map((p) => p.id))
      setD(next)
      setError(null)
      // Label photos are an extra: the page works without them. Fetched on the
      // first look and after this page changes a lot or a photo, not on the poll
      // (each call signs fresh URLs, so every photo would download again).
      if (photosFor.current !== next.session.id) void loadPhotos(next.session.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the session')
    }
  }, [toast, loadPhotos])

  useEffect(() => {
    load()
  }, [load, ref])

  // live: progress and new cuppers while the table is cupping
  const live = d?.session.status === 'open' || d?.session.status === 'revealed'
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => document.visibilityState === 'visible' && load(), POLL_MS)
    return () => clearInterval(t)
  }, [live, load])

  const code = d?.session.code
  useEffect(() => {
    if (!code) return
    QRCode.toDataURL(guestUrl(code), { width: 360, margin: 1, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr(null))
  }, [code])

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn()
      if (ok) toast({ title: ok })
      await load()
    } catch (e) {
      toast({ title: 'Something went wrong', description: e instanceof Error ? e.message : undefined, variant: 'destructive' })
    }
  }

  const patch = (body: Record<string, unknown>) => staffApi(`/api/calibration/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
  const setStatus = (status: SessionStatus, ok: string) => act(() => patch({ status }), ok)

  if (error && !d) return <div className="p-6"><p className="text-sm text-destructive">{error}</p></div>
  if (!d) return <div className="space-y-3 p-6"><Skeleton className="h-10 w-1/3" /><Skeleton className="h-40 w-full" /></div>

  const { session, samples, participants, progress, per_sample: perSample, companies } = d
  const progressOf = new Map(progress.map((p) => [p.participant_id, p] as const))
  const signUps = (d.company_requests ?? []).filter((r) => r.status === 'pending').length
  const link = guestUrl(session.code)
  const flights = flightsOf(samples)
  const activeFlight = currentFlight(samples, session.active_flight)
  const flightsApi = `/api/calibration/sessions/${id}/flights`

  const sendLots = async (ids: string[], flight: number | 'new') => {
    try {
      const r = await staffApi<{ samples: CalibrationSample[] }>(flightsApi, { method: 'POST', body: JSON.stringify({ samples: ids, flight }) })
      const to = flight === 'new' ? Math.max(...flightsOf(r.samples)) : flight
      toast({ title: `${ids.length === 1 ? '1 lot' : `${ids.length} lots`} moved to flight ${to}` })
      await load()
      return true
    } catch (e) {
      toast({ title: 'Could not move the lots', description: e instanceof Error ? e.message : undefined, variant: 'destructive' })
      return false
    }
  }
  // Moving every lot out of a flight into another merges the two: asked first.
  const moveLots = (ids: string[], flight: number | 'new'): Promise<boolean> => {
    const picked = new Set(ids)
    const emptied = flight === 'new' ? [] : flights.filter((f) => f !== flight && inFlight(samples, f).every((s) => picked.has(s.id)))
    if (!emptied.length) return sendLots(ids, flight)
    const which = emptied.length === 1 ? `flight ${emptied[0]}` : `flights ${emptied.join(' and ')}`
    return new Promise((resolve) =>
      setConfirm({
        title: `Merge ${which} into flight ${flight}?`,
        body: `Every lot of ${which} moves to flight ${flight} and the flights after it move up a number. Scores stay, but guests' rankings of these lots count as one flight from now on.`,
        action: 'Merge',
        destructive: true,
        run: async () => resolve(await sendLots(ids, flight)),
        cancel: () => resolve(false),
      }),
    )
  }
  const serveFlight = (flight: number) =>
    act(
      () => staffApi(flightsApi, { method: 'PUT', body: JSON.stringify({ active: flight }) }),
      session.status === 'draft' ? `Flight ${flight} goes first` : `Flight ${flight} is on the table: guests see it now`,
    )

  const lockFlight = (flight: number, locked: boolean) =>
    act(
      () => staffApi(flightsApi, { method: 'PATCH', body: JSON.stringify({ flight, locked }) }),
      locked ? `Flight ${flight} locked: its scores and ranking are final` : `Flight ${flight} unlocked: guests can change it again`,
    )

  const statusActions = (() => {
    switch (session.status) {
      case 'draft':
        return (
          <Button disabled={!samples.length} onClick={() => setStatus('open', 'Session open: guests can join and score')}>
            Open for cupping
          </Button>
        )
      case 'open':
        return (
          <>
            <Button variant="outline" onClick={() => setStatus('draft', 'Back to draft')}>Back to draft</Button>
            <Button
              onClick={() => setConfirm({
                title: 'Reveal the results?',
                body: `Every phone gets the results tab${session.blind ? ' and the lot details' : ''}. Guests can still change their scores until you close the session.`,
                action: 'Reveal',
                run: () => setStatus('revealed', 'Results revealed'),
              })}
            >
              Reveal results
            </Button>
          </>
        )
      case 'revealed':
        return (
          <>
            <Button variant="outline" onClick={() => setStatus('open', 'Results hidden again')}>Hide results</Button>
            <Button
              onClick={() => setConfirm({
                title: 'Close the session?',
                body: 'Scores and rankings freeze. Guests keep read-only access to their sheets and the results.',
                action: 'Close session',
                run: () => setStatus('closed', 'Session closed'),
              })}
            >
              Close session
            </Button>
          </>
        )
      case 'closed':
        return <Button variant="outline" onClick={() => setStatus('revealed', 'Session reopened')}>Reopen</Button>
    }
  })()

  return (
    <div className="space-y-3 px-4 py-4 sm:px-6">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-[min(320px,100%)] flex-1 space-y-1">
            {/* below lg the app's menu floats at the top left: the title starts after it */}
            <div className="flex flex-wrap items-center gap-2 max-lg:min-h-10 max-lg:pl-11">
              <Link href="/calibration" aria-label="Back to calibration" title="Calibration" className="-ml-1.5 grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
                <ChevronLeft className="h-5 w-5" />
              </Link>
              <h1 className="text-xl font-bold tracking-tight">{session.title}</h1>
              <StatusBadge status={session.status} />
              {session.blind && <Badge variant="outline">Blind</Badge>}
              <Badge variant="outline">{session.share_results ? 'Results shared' : 'Personal results'}</Badge>
            </div>
            {d.trip && (
              <a href={d.trip.url} className="block text-xs text-muted-foreground underline-offset-2 hover:underline">
                {`Trip: ${d.trip.trip_title} · ${d.trip.visit_title}`}
              </a>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>
                {new Date(`${session.session_date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}
                {session.location && ` · ${session.location}`}
                {` · ${session.form.name}`}
                {scalesNote(session.form) && ` ${scalesNote(session.form)}`}
                {` · ${session.cups_per_sample} ${session.cups_per_sample === 1 ? 'cup' : 'cups'} per lot, ${CUP_LAYOUT_LABEL[session.cup_layout].toLowerCase()}`}
              </span>
              {companies.map((c) => (
                <Badge key={c.id} variant="secondary" className="font-normal">{c.name}</Badge>
              ))}
            </div>
          </div>
          {/* on a phone the actions wrap under the title, finger-sized */}
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full sm:shrink-0 sm:justify-end coarse:[&>button]:h-10">
            <Button variant="outline" onClick={() => setCardsOpen(true)} disabled={!samples.length}>
              <Printer className="mr-2 h-4 w-4" />
              Print cards
            </Button>
            <Button
              variant="outline"
              onClick={() => window.open(`/calibration/${d.slug ?? id}/report`, `calibration-report-${id}`, 'popup,width=1280,height=720')}
              disabled={!samples.length}
              title="Opens in its own window: drag it to the TV and press F for full screen"
            >
              <Presentation className="mr-2 h-4 w-4" />
              TV report
            </Button>
            {flights.length > 1 && (
              // the flight on the table: guests see it and the ones before it
              <div role="group" aria-label="Flight on the table" className="flex h-10 items-center rounded-md border bg-background sm:h-9">
                <Button variant="ghost" size="icon" className="h-full w-9 rounded-r-none" aria-label="Previous flight" disabled={activeFlight <= flights[0]}
                  onClick={() => serveFlight(flights[flights.indexOf(activeFlight) - 1])}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-1.5 text-sm font-medium tabular-nums" aria-live="polite">Flight {activeFlight} of {flights.length}</span>
                <Button variant="ghost" size="icon" className="h-full w-9 rounded-l-none" aria-label="Next flight" disabled={activeFlight >= flights[flights.length - 1]}
                  onClick={() => serveFlight(flights[flights.indexOf(activeFlight) + 1])}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
            {statusActions}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="More"><MoreHorizontal className="h-4 w-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setSettingsOpen(true)}><Settings2 className="mr-2 h-4 w-4" />Settings</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => window.open(link, '_blank', 'noopener')}><ExternalLink className="mr-2 h-4 w-4" />Open guest page</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={() => setConfirm({
                    title: 'Delete this session?',
                    body: 'Guests lose access and the session leaves the list. Scores are kept in the database.',
                    action: 'Delete',
                    destructive: true,
                    run: async () => {
                      await staffApi(`/api/calibration/sessions/${id}`, { method: 'DELETE' })
                      router.push('/calibration')
                    },
                  })}
                >
                  <Trash2 className="mr-2 h-4 w-4" />Delete session
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* the invitation: any card's QR works too */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2">
        {qr && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt="QR code to join" className="h-16 w-16 rounded-md bg-white p-0.5" />
        )}
        <div className="min-w-[12rem] flex-1">
          <p className="flex min-w-0 items-baseline gap-2 text-sm">
            <span className="shrink-0 font-medium">Guest link</span>
            <span className="truncate font-mono text-muted-foreground">{link}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {session.status === 'draft'
              ? 'Guests can join once you open the session. Print the cards meanwhile.'
              : 'Show this on a screen or let guests scan any sample card. Staff marked as cuppers who join on their phone while signed in cup as the Wolthers reference.'}
          </p>
        </div>
        <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1 coarse:[&>*]:h-10">
          <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast({ title: 'Link copied' }))}>
            <Copy className="mr-2 h-4 w-4" />Copy
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Open</a>
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <div className="flex items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="lots">Lots ({samples.length})</TabsTrigger>
            <TabsTrigger value="cuppers">
              Cuppers ({participants.length})
              {signUps > 0 && <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-4 text-primary-foreground" title="Company sign-ups to review">{signUps}</span>}
            </TabsTrigger>
            <TabsTrigger value="results">Results</TabsTrigger>
          </TabsList>
          {tab === 'lots' && <Button size="sm" onClick={() => setSampleEdit({ sample: null })}><Plus className="mr-2 h-4 w-4" />Add lot</Button>}
        </div>

        <TabsContent value="lots" className="space-y-3">
          {samples.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">Add the lots on the table. Each gets a number and a QR card.</div>
          ) : (
            <LotList
              samples={samples}
              photos={photos}
              activeFlight={activeFlight}
              lockedFlights={session.locked_flights ?? []}
              frozen={session.status === 'revealed' || session.status === 'closed'}
              cuppers={participants.length}
              complete={(sid) => perSample.find((x) => x.sample_id === sid)?.complete ?? 0}
              onReorder={(order) => act(() => staffApi(`/api/calibration/sessions/${id}/samples`, { method: 'PUT', body: JSON.stringify({ order }) }))}
              onMove={moveLots}
              onActivate={serveFlight}
              onLock={lockFlight}
              onGrade={setGradeFor}
              onEdit={(s) => setSampleEdit({ sample: s })}
              onDelete={(s) => setConfirm({
                title: `Delete lot ${s.position}?`,
                body: `${s.name} and every score on it are removed. The lots after it move up a number, so reprint the cards.`,
                action: 'Delete',
                destructive: true,
                run: () => act(async () => {
                  await staffApi(`/api/calibration/sessions/${id}/samples/${s.id}`, { method: 'DELETE' })
                  void loadPhotos(id)
                }, 'Lot deleted'),
              })}
            />
          )}
        </TabsContent>

        <TabsContent value="cuppers" className="space-y-3">
          <CompanyRequests sessionId={id} requests={d.company_requests ?? []} onChanged={load} />
          {participants.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              {session.status === 'draft' ? 'Nobody yet. Open the session and guests join by scanning a card.' : 'Nobody has joined yet.'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="px-4 py-2 font-medium">Cupper</th>
                    <th className="px-2 py-2 font-medium">Company</th>
                    <th className="px-2 py-2 font-medium">Scored</th>
                    <th className="px-2 py-2 font-medium">Cups flagged</th>
                    <th className="px-2 py-2 font-medium">Ranking</th>
                    <th className="px-2 py-2 font-medium">Last seen</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {participants.map((p) => {
                    const pr = progressOf.get(p.id)
                    const pct = samples.length ? ((pr?.complete ?? 0) / samples.length) * 100 : 0
                    return (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="px-4 py-2">
                          <span className="font-medium">{p.display_name}</span>
                          {p.is_host && <Badge className="ml-2 bg-[var(--cal-ref)] text-white hover:bg-[var(--cal-ref)]">Reference</Badge>}
                          {p.has_account && <span className="ml-2 text-xs text-muted-foreground">account</span>}
                          <span className="ml-2 text-xs uppercase text-muted-foreground">{p.locale}</span>
                        </td>
                        <td className="px-2 py-2 text-muted-foreground">{p.company_name ?? '–'}</td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[var(--cal-bar)]" style={{ width: `${pct}%` }} /></div>
                            <span className="tabular-nums">{pr?.complete ?? 0}/{samples.length}</span>
                          </div>
                        </td>
                        <td className="px-2 py-2 tabular-nums">{pr?.cups_flagged ?? 0}</td>
                        <td className="px-2 py-2 tabular-nums">{pr?.ranked ? `${pr.ranked} lots` : '–'}</td>
                        <td className="px-2 py-2 text-muted-foreground">{ago(p.last_seen_at)}</td>
                        <td className="px-2 py-2 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${p.display_name}`}><MoreHorizontal className="h-4 w-4" /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => act(() => staffApi(`/api/calibration/sessions/${id}/participants/${p.id}`, { method: 'PATCH', body: JSON.stringify({ is_host: !p.is_host }) }))}>
                                <Star className="mr-2 h-4 w-4" />{p.is_host ? 'Not a reference' : 'Make Wolthers reference'}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onSelect={() => setConfirm({
                                  title: `Remove ${p.display_name}?`,
                                  body: 'Their scores leave the results and their phone loses the seat.',
                                  action: 'Remove',
                                  destructive: true,
                                  run: () => act(() => staffApi(`/api/calibration/sessions/${id}/participants/${p.id}`, { method: 'DELETE' }), 'Cupper removed'),
                                })}
                              >
                                <UserMinus className="mr-2 h-4 w-4" />Remove
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">The Wolthers reference is the yardstick on every chart. Staff marked as cuppers who join while signed in become references; you can switch anyone here.</p>
        </TabsContent>

        <TabsContent value="results">
          {tab === 'results' && <StaffResultsPanel id={id} live={live} status={session.status} />}
        </TabsContent>
      </Tabs>

      <SessionFormDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        mode="edit"
        initial={sessionFormFrom(session, companies)}
        lockScoring={d.score_count > 0}
        onSubmit={async (v) => {
          const body: Record<string, unknown> = { ...v }
          // Unchanged companies stay as they are: guests may have added theirs since the dialog opened.
          if (JSON.stringify(v.companies) === JSON.stringify(sessionFormFrom(session, companies).companies)) delete body.companies
          if (d.score_count > 0) {
            delete body.form
          } else if (v.form.source === session.form.source && v.form.source_id === session.form.source_id && JSON.stringify([v.form.scales, v.form.removed, v.form.added]) === JSON.stringify([session.form.scales ?? [], session.form.removed ?? [], session.form.added ?? []])) {
            delete body.form // keep the frozen copy
          }
          await patch(body)
          await load()
          toast({ title: 'Settings saved' })
        }}
      />

      <SampleDialog
        open={!!sampleEdit}
        onOpenChange={(o) => !o && setSampleEdit(null)}
        title={sampleEdit?.sample ? `Lot ${sampleEdit.sample.position}` : 'Add a lot'}
        initial={sampleEdit?.sample ? pickText(sampleEdit.sample) : emptySampleText()}
        addAnother={!sampleEdit?.sample}
        kept={sampleEdit?.sample ? photos[sampleEdit.sample.id] : undefined}
        onRemoveKept={async (photoId) => {
          const sample = sampleEdit?.sample
          if (!sample) return
          await staffApi(`/api/calibration/sessions/${id}/samples/${sample.id}/photos/${photoId}`, { method: 'DELETE' })
          await Promise.all([load(), loadPhotos(id)])
        }}
        onSubmit={async (v, newPhotos) => {
          let lotId: string | undefined
          if (sampleEdit?.sample) {
            lotId = sampleEdit.sample.id
            await staffApi(`/api/calibration/sessions/${id}/samples/${lotId}`, { method: 'PATCH', body: JSON.stringify(v) })
          } else {
            const r = await staffApi<{ created?: string[] }>(`/api/calibration/sessions/${id}/samples`, { method: 'POST', body: JSON.stringify(v) })
            lotId = r.created?.[0]
          }
          // the lot is saved either way; a photo that fails to upload only gets a toast
          if (newPhotos.length > 0) {
            try {
              if (!lotId) throw new Error('no lot')
              await staffApi(`/api/calibration/sessions/${id}/samples/${lotId}/photos`, { method: 'POST', body: JSON.stringify({ images: newPhotos }) })
            } catch {
              toast({ title: 'Lot saved, but its label photos could not be kept', variant: 'destructive' })
            }
          }
          await Promise.all([load(), loadPhotos(id)])
        }}
      />

      <GradingDialog
        open={!!gradeFor}
        onOpenChange={(o) => !o && setGradeFor(null)}
        sampleName={gradeFor ? `${gradeFor.position}. ${gradeFor.name}` : ''}
        quality={gradeFor?.quality}
        initial={gradeFor?.grading ?? null}
        onSubmit={async (g) => {
          if (!gradeFor) return
          await staffApi(`/api/calibration/sessions/${id}/samples/${gradeFor.id}`, { method: 'PATCH', body: JSON.stringify({ grading: g }) })
          await load()
          toast({ title: 'Grading saved' })
        }}
      />

      <CardsDialog open={cardsOpen} onOpenChange={setCardsOpen} session={session} samples={samples} />

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent onEscapeKeyDown={() => confirm?.cancel?.()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => confirm?.cancel?.()}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={confirm?.destructive ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : undefined}
              onClick={async () => {
                const c = confirm
                setConfirm(null)
                if (c) await c.run().catch((e) => toast({ title: 'Something went wrong', description: e instanceof Error ? e.message : undefined, variant: 'destructive' }))
              }}
            >
              {confirm?.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function pickText(s: CalibrationSample): SampleText {
  return {
    name: s.name, farm: s.farm, producer: s.producer, origin: s.origin, region: s.region, exporter: s.exporter, reference: s.reference,
    variety: s.variety, process: s.process, crop_year: s.crop_year, altitude: s.altitude, screen: s.screen, quality: s.quality, notes: s.notes,
  }
}

/** The presentation: names on, in the language of the room, full screen on the projector. */
function StaffResultsPanel({ id, live, status }: { id: string; live: boolean; status: SessionStatus }) {
  const [r, setR] = useState<StaffResults | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [locale, setLocale] = useState<Locale>('en')
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      setR(await staffApi<StaffResults>(`/api/calibration/sessions/${id}/results`))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the results')
    }
  }, [id])
  useEffect(() => {
    load()
    if (!live) return
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 15_000)
    return () => clearInterval(t)
  }, [load, live])

  const people = useMemo(() => (r?.participants ?? []).map((p) => ({ id: p.id, name: p.name, company: p.company, is_host: p.is_host, is_me: false })), [r])

  if (error && !r) return <p className="text-sm text-destructive">{error}</p>
  if (!r) return <Skeleton className="h-64 w-full" />

  return (
    <div ref={box} className="space-y-3 overflow-y-auto bg-background [&:fullscreen]:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {status === 'draft' || status === 'open' ? 'Only you see this until you reveal the results. ' : 'Guests see the same charts on their phones, without names. '}
          Updates live while the session is open.
        </p>
        <div className="flex items-center gap-2">
          <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Presentation language">
            {LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
          </select>
          <Button variant="outline" size="sm" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())}>
            <Maximize2 className="mr-2 h-4 w-4" />Present
          </Button>
        </div>
      </div>
      <CalibrationI18nProvider locale={locale}>
        <ResultsView
          mode="staff"
          results={r.results}
          form={r.session.form}
          layout={r.session.cup_layout}
          samples={r.samples.map((s) => ({ id: s.id, position: s.position, name: s.name, grading: s.grading }))}
          people={people}
          shared={r.session.share_results}
        />
      </CalibrationI18nProvider>
    </div>
  )
}
