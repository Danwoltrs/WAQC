'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Table2, BarChart3 } from 'lucide-react'
import { quarter, type ParticipantStats, type Results, type SampleStats } from '@/lib/calibration/stats'
import { scaleValues } from '@/lib/calibration/forms'
import { attributeRows } from '@/lib/calibration/attributes'
import { isGraded, type Grading } from '@/lib/calibration/grading'
import type { CalibrationForm, CupLayout, ScoreRow } from '@/lib/calibration/types'
import { CupMap } from '../cup-map'
import { cn } from '@/lib/utils'
import { agreementRows } from '@/lib/calibration/agreement'
import { AgreementList } from '../agreement-chart'
import { AttributeGrid, AttributeRadar, GradingChart } from '../attribute-charts'
import { SampleTabs } from '../sample-tabs'
import { useI18n } from '../i18n-context'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FlavorSunburst } from './flavor-sunburst'

export interface ResultsSample {
  id: string
  position: number
  name: string
  hidden?: boolean
  /** The Wolthers green grading, when the lot was graded and the guest may see it. */
  grading?: Grading | null
}

export interface ResultsPerson {
  id: string
  /** Null on a guest's phone unless the table agreed to share results. */
  name: string | null
  company: string | null
  is_host: boolean
  is_me: boolean
}

export interface ResultsViewProps {
  results: Results
  form: CalibrationForm
  /** How the cups stand on the table; the cup chart mirrors it. */
  layout: CupLayout
  samples: ResultsSample[]
  people: ResultsPerson[]
  /** The viewer's own scores (guest), to mark "you" on every chart. */
  myScores?: ScoreRow[]
  mode: 'guest' | 'staff'
  /**
   * The table agreed to share results: attributes show every cupper against
   * the reference. Otherwise (a personal calibration) the radar of the table
   * with the reader's own line.
   */
  shared?: boolean
}

/** Guest pages lay cards flat, edge to edge; the staff page keeps them framed. */
const FlatCards = createContext(false)

function Card({ title, hint, children, aside }: { title: string; hint?: string; children: React.ReactNode; aside?: React.ReactNode }) {
  const flat = useContext(FlatCards)
  return (
    <section className={flat ? 'py-2' : 'rounded-[20px] border-[0.5px] border-border bg-card p-4 sm:p-6'}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          {hint && <p className="text-[12px] text-muted-foreground">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Legend({ hasRef, hasMe }: { hasRef: boolean; hasMe: boolean }) {
  const i = useI18n()
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[var(--cal-dot)]" />{i.t('cuppers')}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-[3px] rounded-full bg-foreground" />{i.t('table_average')}</span>
      {hasRef && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rotate-45 bg-[var(--cal-ref)]" />{i.t('wolthers_reference')}</span>}
      {hasMe && <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-[2.5px] border-[var(--cal-you)]" />{i.t('you')}</span>}
    </div>
  )
}

function niceDomain(values: number[], fallback: { min: number; max: number }): [number, number] {
  if (!values.length) return [fallback.min, fallback.max]
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  const pad = Math.max(0.5, (hi - lo) * 0.12)
  lo = Math.max(fallback.min, Math.floor(lo - pad))
  hi = Math.min(fallback.max, Math.ceil(hi + pad))
  if (hi <= lo) hi = lo + 1
  return [lo, hi]
}

function ticks([lo, hi]: [number, number], count = 5): number[] {
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

const TOTAL = ' total'

/** One lot's row on the strip: the totals, or one attribute's scores. */
interface StripRow {
  s: SampleStats
  values: { by: string; v: number }[]
  mean: number | null
  sd: number | null
  min: number | null
  max: number | null
  ref: number | null
  n: number
}

function stripRows(results: Results, metric: string): StripRow[] {
  return results.samples.map((s) => {
    if (metric === TOTAL) {
      return { s, values: s.totals.map((t) => ({ by: t.participant_id, v: t.total })), mean: s.mean, sd: s.sd, min: s.min, max: s.max, ref: s.host_mean, n: s.n }
    }
    const a = s.attributes.find((x) => x.attribute === metric)
    const values = a?.values ?? []
    return {
      s,
      values,
      mean: a?.mean ?? null,
      sd: a?.sd ?? null,
      min: values.length ? Math.min(...values.map((x) => x.v)) : null,
      max: values.length ? Math.max(...values.map((x) => x.v)) : null,
      ref: a?.host ?? null,
      n: a?.n ?? 0,
    }
  })
}

/**
 * Each lot on one row: every cupper a dot, the table mean a tick, the
 * reference a diamond, you a ring. The totals by default; one attribute at a
 * time shows where the table split.
 */
function ScoreStrip({ results, form, samples, people }: Pick<ResultsViewProps, 'results' | 'form' | 'samples' | 'people'>) {
  const i = useI18n()
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null)
  const [table, setTable] = useState(false)
  const [metric, setMetric] = useState(TOTAL)
  const personOf = new Map(people.map((p) => [p.id, p] as const))
  const me = people.find((p) => p.is_me)
  const scored = form.attributes.filter((a) => a.scale.type !== 'boolean')
  const picked = scored.find((a) => a.attribute === metric)
  const rows = stripRows(results, picked ? picked.attribute : TOTAL)
  const all = rows.flatMap((r) => r.values.map((t) => t.v))
  const steps = picked ? scaleValues(picked.scale) : []
  const range = picked ? { min: steps[0] ?? 0, max: steps[steps.length - 1] ?? 1 } : results.total_range
  const domain = niceDomain(all, range)
  // Drawn at the box's real width so the text stays readable on a phone. Narrow
  // boxes put each lot's name above its row instead of beside it.
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(640)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [table])
  const stacked = W < 520
  const left = stacked ? 8 : 150
  const right = stacked ? 70 : 92
  const rowH = stacked ? 56 : 44
  const top = 22
  const labelH = stacked ? 16 : 0
  const H = top + rowH * results.samples.length + 8
  const x = (v: number) => left + ((v - domain[0]) / (domain[1] - domain[0])) * (W - left - right)
  const label = (s: SampleStats) => {
    const smp = samples.find((x) => x.id === s.sample_id)
    return smp ? (smp.hidden || !smp.name ? i.t('sample_n', { n: smp.position }) : `${smp.position}. ${smp.name}`) : ''
  }
  const hasRef = rows.some((r) => r.ref !== null)

  return (
    <Card
      title={i.t('scores_by_sample')}
      hint={picked ? i.t('scores_by_sample_hint_attr', { attribute: picked.attribute }) : i.t('scores_by_sample_hint', { max: i.num(results.total_range.max) })}
      aside={
        <div className="flex shrink-0 items-center gap-2">
          {scored.length > 0 && (
            <Select value={metric} onValueChange={(v) => { setMetric(v); setTip(null) }}>
              <SelectTrigger aria-label={i.t('scores_by_sample')} className="h-9 w-[8.5rem] rounded-full text-[13px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TOTAL}>{i.t('total')}</SelectItem>
                {scored.map((a) => <SelectItem key={a.attribute} value={a.attribute}>{a.attribute}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <button type="button" onClick={() => setTable((v) => !v)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-[0.5px] border-border" aria-label={table ? 'Chart' : 'Table'} aria-pressed={table}>
            {table ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
          </button>
        </div>
      }
    >
      {all.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{i.t('no_scores')}</p>
      ) : table ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-[13px] tabular-nums">
            <thead className="text-left text-[11px] text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-2 font-medium">{i.t('sample')}</th>
                <th className="px-2 font-medium">{i.t('mean')}</th>
                <th className="px-2 font-medium">{i.t('spread')}</th>
                <th className="px-2 font-medium">{i.t('range')}</th>
                <th className="px-2 font-medium">{i.t('cuppers')}</th>
                {hasRef && <th className="px-2 font-medium">{i.t('wolthers_reference')}</th>}
                {me && <th className="px-2 font-medium">{i.t('you')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.s.sample_id} className="border-t-[0.5px] border-border">
                  <td className="max-w-[180px] truncate py-1.5 pr-2">{label(r.s)}</td>
                  <td className="px-2 font-semibold">{i.num(quarter(r.mean))}</td>
                  <td className="px-2">{i.num(r.sd)}</td>
                  <td className="px-2">{r.min === null ? '–' : `${i.num(quarter(r.min))}–${i.num(quarter(r.max))}`}</td>
                  <td className="px-2">{r.n}</td>
                  {hasRef && <td className="px-2">{i.num(quarter(r.ref))}</td>}
                  {me && <td className="px-2">{i.num(quarter(r.values.find((t) => t.by === me.id)?.v))}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" ref={box}>
          <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label={i.t('scores_by_sample')} onPointerLeave={() => setTip(null)}>
            {ticks(domain).map((v) => (
              <g key={v}>
                <line x1={x(v)} x2={x(v)} y1={top - 6} y2={H - 8} stroke="currentColor" strokeOpacity={0.08} />
                <text x={x(v)} y={12} textAnchor="middle" fontSize={11} className="fill-muted-foreground">{i.num(v, 1)}</text>
              </g>
            ))}
            {rows.map((row, r) => {
              const s = row.s
              const cy = top + r * rowH + labelH + (rowH - labelH) / 2
              const mine = me ? row.values.find((t) => t.by === me.id) : undefined
              // Grades read to the nearest quarter point, the table's and the reference's too.
              const avg = quarter(row.mean)
              const ref = quarter(row.ref)
              return (
                <g key={s.sample_id}>
                  {stacked ? (
                    <text x={0} y={cy - 17} fontSize={12.5} fontWeight={500} className="fill-foreground">{truncate(label(s), Math.floor(W / 7.5))}</text>
                  ) : (
                    <text x={0} y={cy} dominantBaseline="middle" fontSize={12.5} className="fill-foreground">{truncate(label(s), 21)}</text>
                  )}
                  {row.min !== null && <line x1={x(row.min)} x2={x(row.max!)} y1={cy} y2={cy} stroke="currentColor" strokeOpacity={0.18} strokeWidth={2} strokeLinecap="round" />}
                  {row.values.map((t, k) => {
                    const p = personOf.get(t.by)
                    if (p?.is_me) return null
                    const jitter = ((k % 5) - 2) * 3
                    const who = p?.name ? `${p.name}${p.company ? ` (${p.company})` : ''}` : p?.company ?? i.t('cuppers')
                    return (
                      <circle
                        key={t.by}
                        cx={x(t.v)}
                        cy={cy + jitter}
                        r={5}
                        fill="var(--cal-dot)"
                        stroke="hsl(var(--card))"
                        strokeWidth={1.5}
                        onPointerEnter={() => setTip({ x: x(t.v), y: cy + jitter, text: `${who}: ${i.num(quarter(t.v))}` })}
                        onClick={() => setTip({ x: x(t.v), y: cy + jitter, text: `${who}: ${i.num(quarter(t.v))}` })}
                      />
                    )
                  })}
                  {avg !== null && <rect x={x(avg) - 1.5} y={cy - 13} width={3} height={26} rx={1.5} className="fill-foreground" onPointerEnter={() => setTip({ x: x(avg), y: cy - 13, text: `${i.t('table_average')}: ${i.num(avg)}` })} />}
                  {ref !== null && (
                    <rect x={x(ref) - 5.5} y={cy - 5.5} width={11} height={11} transform={`rotate(45 ${x(ref)} ${cy})`} fill="var(--cal-ref)" stroke="hsl(var(--card))" strokeWidth={1.5}
                      onPointerEnter={() => setTip({ x: x(ref), y: cy, text: `${i.t('wolthers_reference')}: ${i.num(ref)}` })} />
                  )}
                  {mine && (
                    <circle cx={x(mine.v)} cy={cy} r={7.5} fill="none" stroke="var(--cal-you)" strokeWidth={3}
                      onPointerEnter={() => setTip({ x: x(mine.v), y: cy, text: `${i.t('you')}: ${i.num(quarter(mine.v))}` })} />
                  )}
                  <text x={W - right + 10} y={cy} dominantBaseline="middle" fontSize={12} className="fill-foreground tabular-nums">
                    <tspan fontWeight={600}>{i.num(avg)}</tspan>
                    <tspan className="fill-muted-foreground" fontSize={11}>{row.sd !== null ? ` ±${i.num(row.sd, picked ? 2 : 1)}` : ''}</tspan>
                  </text>
                </g>
              )
            })}
          </svg>
          {tip && (
            <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-[8px] bg-foreground px-2 py-1 text-[12px] text-background shadow" style={{ left: `${(tip.x / W) * 100}%`, top: `calc(${(tip.y / H) * 100}% - 8px)` }}>
              {tip.text}
            </div>
          )}
          <div className="mt-2"><Legend hasRef={hasRef} hasMe={!!me} /></div>
        </div>
      )}
    </Card>
  )
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

const signed = (n: number, fmt: (n: number) => string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`

/** The attribute a cupper is furthest from the table on, in one direction; none within a quarter point. */
function furthestOn(p: ParticipantStats) {
  const top = [...p.attributes].sort((a, b) => Math.abs(b.bias ?? 0) - Math.abs(a.bias ?? 0))[0]
  return top && Math.abs(top.bias ?? 0) > 0.25 ? { attribute: top.attribute, bias: top.bias ?? 0 } : null
}

/**
 * Guest: how close they sat to the table. Staff: every cupper, closest first.
 * Distances are per attribute, in points of the form's scale.
 */
function CalibrationSummary({ results, people, mode }: Pick<ResultsViewProps, 'results' | 'people' | 'mode'>) {
  const i = useI18n()
  const me = people.find((p) => p.is_me)
  const byId = new Map(results.participants.map((p) => [p.participant_id, p] as const))
  if (mode === 'guest') {
    const mine = me ? byId.get(me.id) : undefined
    if (!mine || mine.mean_abs_dev === null) return null
    const bias = mine.bias ?? 0
    const sentence = Math.abs(bias) < 0.1 ? i.t('bias_even') : bias > 0 ? i.t('bias_higher', { n: i.num(Math.abs(bias)) }) : i.t('bias_lower', { n: i.num(Math.abs(bias)) })
    const gap = furthestOn(mine)
    return (
      <Card title={i.t('your_calibration')}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-[32px] font-semibold leading-none tabular-nums">{i.num(mine.mean_abs_dev)}</p>
            <p className="mt-1 text-[12px] text-muted-foreground">{i.t('distance_from_table')}</p>
          </div>
          {mine.host_abs_dev !== null && (
            <div>
              <p className="text-[32px] font-semibold leading-none tabular-nums text-[var(--cal-ref)]">{i.num(mine.host_abs_dev)}</p>
              <p className="mt-1 text-[12px] text-muted-foreground">{i.t('distance_from_reference')}</p>
            </div>
          )}
        </div>
        <p className="mt-3 text-[13px]">{sentence}</p>
        {gap && (
          <p className="mt-1 text-[13px]">
            {i.t(gap.bias > 0 ? 'furthest_higher' : 'furthest_lower', { attribute: gap.attribute, n: i.num(Math.abs(gap.bias)) })}
          </p>
        )}
      </Card>
    )
  }
  const rows = people
    .map((p) => ({ p, s: byId.get(p.id) }))
    .filter((r) => r.s && r.s.scored > 0)
    .sort((a, b) => (a.s!.mean_abs_dev ?? 99) - (b.s!.mean_abs_dev ?? 99))
  if (!rows.length) return null
  const maxDev = Math.max(0.5, ...rows.map((r) => r.s!.mean_abs_dev ?? 0))
  return (
    <Card
      title="Calibration by cupper"
      hint="How far each cupper's scores sit from the average of the others, attribute by attribute, in points of the form's scale. A high and a low don't cancel out. Closest to the table first."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[13px] tabular-nums">
          <thead className="text-left text-[11px] text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-2 font-medium">Cupper</th>
              <th className="px-2 font-medium">Company</th>
              <th className="px-2 font-medium">Lots</th>
              <th className="w-[30%] px-2 font-medium">Distance from table</th>
              <th className="px-2 font-medium">Bias</th>
              <th className="px-2 font-medium">Furthest on</th>
              <th className="px-2 font-medium">From reference</th>
              <th className="px-2 font-medium">Cups flagged</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, s }) => {
              const gap = furthestOn(s!)
              return (
              <tr key={p.id} className="border-t-[0.5px] border-border">
                <td className="py-1.5 pr-2 font-medium">{p.name}{p.is_host && <span className="ml-1.5 rounded-full bg-[var(--cal-ref)]/15 px-1.5 text-[10px] font-semibold text-[var(--cal-ref)]">REF</span>}</td>
                <td className="px-2 text-muted-foreground">{p.company ?? '–'}</td>
                <td className="px-2">{s!.scored}</td>
                <td className="px-2">
                  <span className="flex items-center gap-2">
                    <span className="h-2 rounded-r-[4px] bg-[var(--cal-bar)]" style={{ width: `${((s!.mean_abs_dev ?? 0) / maxDev) * 100}%`, minWidth: 2 }} />
                    <span>{i.num(s!.mean_abs_dev, 2)}</span>
                  </span>
                </td>
                <td className="px-2">{s!.bias === null ? '–' : signed(s!.bias, (n) => i.num(n))}</td>
                <td className="whitespace-nowrap px-2">{gap ? <>{gap.attribute} <span className="text-muted-foreground">{signed(gap.bias, (n) => i.num(n))}</span></> : '–'}</td>
                <td className="px-2">{i.num(s!.host_abs_dev, 2)}</td>
                <td className="px-2">{s!.cups_flagged}</td>
              </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** The cups of one lot as they stood, what each was rejected for, then the detail per defect. */
function CupHeat({ stats, layout, myScore }: { stats: SampleStats; layout: CupLayout; myScore?: ScoreRow }) {
  const i = useI18n()
  const mine = useMemo(() => new Set(myScore?.cup_defects.map((d) => d.cup) ?? []), [myScore])
  return (
    <div className="space-y-4">
      <CupMap cups={stats.cups} layout={layout} unit="0.27em" mine={mine} className="flex flex-col items-center" />
      {stats.defects.length > 0 && (
        <ul className="space-y-1.5 text-[13px]">
          {stats.defects.map((d) => {
            const kind = d.kind
            return (
              <li key={d.defect} className="flex items-center justify-between gap-2">
                <span className="font-medium">{i.defect(d.defect)}</span>
                <span className="text-muted-foreground tabular-nums">
                  {i.t('cups_flagged')}: <span className="text-foreground">{d.cups}</span> · {i.t('cuppers')}: <span className="text-foreground">{d.participants}</span> · {i.t('intensity')}: <span className="text-foreground">{i.num(d.mean_intensity, 1)}</span> ({kind === 'fault' ? i.t('fault') : i.t('taint')})
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function DescriptorList({ items }: { items: { key: string; path: string[]; count: number }[] }) {
  const i = useI18n()
  if (!items.length) return <p className="text-[13px] text-muted-foreground">{i.t('no_descriptors')}</p>
  const top = items.slice(0, 10)
  const max = top[0].count
  return (
    <div>
      <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{i.t('most_mentioned')}</p>
      <ul className="space-y-1.5">
        {top.map((d) => (
          <li key={d.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-2 text-[13px]">
            <span className="truncate" title={d.path.map((p) => i.wheel(p)).join(' / ')}>{i.leaf(d.path)}</span>
            <span className="h-2.5 rounded-r-[4px] bg-[var(--cal-bar)]" style={{ width: `${(d.count / max) * 100}%`, minWidth: 3 }} />
            <span className="tabular-nums text-muted-foreground">{d.count}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Preferences({ results, samples, people }: Pick<ResultsViewProps, 'results' | 'samples' | 'people'>) {
  const i = useI18n()
  if (results.voters === 0) return null
  const name = (id: string) => {
    const s = samples.find((x) => x.id === id)
    return s ? (s.hidden || !s.name ? i.t('sample_n', { n: s.position }) : `${s.position}. ${s.name}`) : ''
  }
  void people
  // A ranking a flight: each flight's lots were ranked among themselves.
  const flights = results.flights?.length ? results.flights : [{ flight: 1, voters: results.voters }]
  const several = flights.length > 1
  return (
    <>
      {flights.filter((f) => f.voters > 0).map((f) => {
        const rows = results.ranking.filter((r) => !several || (r.flight ?? 1) === f.flight)
        const max = Math.max(1, ...rows.map((r) => r.points))
        return (
          <Card
            key={f.flight}
            title={several ? `${i.t('preferred_lots')} · ${i.t('flight_n', { n: f.flight })}` : i.t('preferred_lots')}
            hint={i.t('voters', { n: f.voters })}
          >
            <ol className="space-y-2">
              {rows.map((r, k) => (
                <li key={r.sample_id} className="grid grid-cols-[24px_minmax(0,1fr)] items-center gap-2">
                  <span className={cn('grid h-6 w-6 place-items-center rounded-full text-[12px] font-semibold', k === 0 ? 'bg-[var(--cal-bar)] text-white' : 'bg-muted')}>{k + 1}</span>
                  <div className="min-w-0">
                    <div className="flex items-baseline justify-between gap-2 text-[13px]">
                      <span className="truncate font-medium">{name(r.sample_id)}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        <span className="font-semibold text-foreground">{r.points}</span> {i.t('points')}{r.first_votes ? ` · ${r.first_votes} ${i.t('first_choice')}` : ''}
                      </span>
                    </div>
                    <div className="mt-1 h-2.5 rounded-r-[4px] bg-[var(--cal-bar)]" style={{ width: `${(r.points / max) * 100}%`, minWidth: r.points ? 3 : 0 }} />
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        )
      })}
    </>
  )
}

function CompanyTable({ results, samples }: Pick<ResultsViewProps, 'results' | 'samples'>) {
  const i = useI18n()
  const companies = [...new Set(results.samples.flatMap((s) => s.by_company.map((c) => c.company)))].sort()
  if (companies.length < 2) return null
  return (
    <Card title={i.t('by_company')}>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] tabular-nums">
          <thead className="text-left text-[11px] text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-2 font-medium">{i.t('company')}</th>
              {results.samples.map((s) => {
                const smp = samples.find((x) => x.id === s.sample_id)
                return <th key={s.sample_id} className="px-2 text-right font-medium">{smp?.position}</th>
              })}
            </tr>
          </thead>
          <tbody>
            {companies.map((c) => (
              <tr key={c} className="border-t-[0.5px] border-border">
                <td className="max-w-[160px] truncate py-1.5 pr-2 font-medium">{c}</td>
                {results.samples.map((s) => {
                  const v = s.by_company.find((x) => x.company === c)
                  const own = quarter(v?.mean)
                  const avg = quarter(s.mean)
                  const delta = own !== null && avg !== null ? own - avg : null
                  return (
                    <td key={s.sample_id} className="px-2 text-right">
                      {i.num(own)}
                      {delta !== null && delta !== 0 && <span className="ml-1 text-[10px] text-muted-foreground">{delta > 0 ? '+' : '−'}{i.num(Math.abs(delta))}</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr className="border-t border-border font-semibold">
              <td className="py-1.5 pr-2">{i.t('table_average')}</td>
              {results.samples.map((s) => <td key={s.sample_id} className="px-2 text-right">{i.num(quarter(s.mean))}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Staff: the classic calibration sheet, every cupper against every lot, shaded by distance from the lot's mean. */
function StaffMatrix({ results, samples, people }: Pick<ResultsViewProps, 'results' | 'samples' | 'people'>) {
  const i = useI18n()
  const rows = people.filter((p) => results.samples.some((s) => s.totals.some((t) => t.participant_id === p.id)))
  if (!rows.length) return null
  const shade = (delta: number) => {
    const a = Math.min(1, Math.abs(delta) / 3) * 0.55
    return delta > 0 ? `rgba(37, 125, 224, ${a})` : `rgba(236, 70, 71, ${a})`
  }
  return (
    <Card title="Every cupper, every lot" hint="Blue: above the lot's mean. Red: below. The deeper the shade, the further away (3 points or more is full).">
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] tabular-nums">
          <thead className="text-left text-[11px] text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-2 font-medium">Cupper</th>
              {results.samples.map((s) => {
                const smp = samples.find((x) => x.id === s.sample_id)
                return <th key={s.sample_id} className="px-2 text-right font-medium" title={smp?.name}>{smp?.position}</th>
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-t-[0.5px] border-border">
                <td className="max-w-[200px] truncate py-1.5 pr-2">
                  <span className="font-medium">{p.name}</span>
                  {p.company && <span className="text-muted-foreground"> · {p.company}</span>}
                </td>
                {results.samples.map((s) => {
                  const t = s.totals.find((x) => x.participant_id === p.id)
                  const avg = quarter(s.mean)
                  const delta = t && avg !== null ? t.total - avg : null
                  return (
                    <td key={s.sample_id} className="px-2 py-1 text-right" style={delta !== null ? { background: shade(delta) } : undefined}>
                      {t ? i.num(quarter(t.total)) : '–'}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr className="border-t border-border font-semibold">
              <td className="py-1.5 pr-2">Mean</td>
              {results.samples.map((s) => <td key={s.sample_id} className="px-2 text-right">{i.num(quarter(s.mean))}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  )
}

export function ResultsView({ results, form, layout, samples, people, myScores = [], mode, shared = false }: ResultsViewProps) {
  const i = useI18n()
  const [focus, setFocus] = useState<string | 'all'>('all')
  const focused = focus === 'all' ? null : results.samples.find((s) => s.sample_id === focus) ?? null
  const myScoreFor = (id: string) => myScores.find((s) => s.sample_id === id)
  const hostIds = useMemo(() => new Set(people.filter((p) => p.is_host).map((p) => p.id)), [people])
  const meId = people.find((p) => p.is_me)?.id ?? null

  const picks = useMemo(() => {
    if (focused) return focused.descriptors.flatMap((d) => Array.from({ length: d.count }, () => d.path))
    return results.descriptors.flatMap((d) => Array.from({ length: d.count }, () => d.path))
  }, [focused, results.descriptors])
  const myPicks = focused ? myScoreFor(focused.sample_id)?.descriptors ?? [] : myScores.flatMap((s) => s.descriptors)
  const descriptorItems = focused ? focused.descriptors : results.descriptors
  const focusedGrading = focused ? samples.find((x) => x.id === focused.sample_id)?.grading ?? null : null
  const graded = isGraded(focusedGrading) ? focusedGrading : null
  const label = (id: string) => {
    const s = samples.find((x) => x.id === id)
    return s ? (s.hidden || !s.name ? i.t('sample_n', { n: s.position }) : s.name) : ''
  }

  return (
    <FlatCards.Provider value={mode === 'guest'}>
      <div className="cal-viz space-y-3 sm:space-y-4">
        <CalibrationSummary results={results} people={people} mode={mode} />
        <ScoreStrip results={results} form={form} samples={samples} people={people} />
        {mode === 'staff' && <StaffMatrix results={results} samples={samples} people={people} />}

        <SampleTabs
          label={i.t('all_samples')}
          active={focus}
          onSelect={setFocus}
          className="-mx-4 sm:mx-0"
          innerClassName="px-2 sm:px-0"
          tabs={[
            { id: 'all', name: i.t('all_samples') },
            ...results.samples.map((s) => {
              const smp = samples.find((x) => x.id === s.sample_id)
              return { id: s.sample_id, number: smp?.position, name: smp && !smp.hidden ? smp.name : null }
            }),
          ]}
        />

        <Card title={i.t('flavors_found')} hint={`${focused ? label(focused.sample_id) : i.t('all_samples')} · ${i.t('flavors_hint')}`}>
          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <FlavorSunburst picks={picks} mine={myPicks} size={mode === 'staff' ? 460 : 320} />
            {focused ? (
              <AgreementList
                rows={agreementRows(focused.descriptors, hostIds, meId)}
                total={focused.scored_by}
                showMe={!!meId}
                className="text-[14px]"
              />
            ) : (
              <DescriptorList items={descriptorItems} />
            )}
          </div>
        </Card>

        {focused ? (
          <>
            <Card title={i.t('attribute_profile')} hint={label(focused.sample_id)}>
              <div className="text-[13px] sm:text-[14px]">
                {shared ? (
                  <AttributeGrid rows={attributeRows(form, focused.attributes, hostIds, meId)} people={people} />
                ) : (
                  <AttributeRadar rows={attributeRows(form, focused.attributes, hostIds, meId)} />
                )}
              </div>
            </Card>
            <div className={cn('grid gap-3 sm:gap-4', graded && 'lg:grid-cols-2')}>
              <Card title={i.t('defects_found')} hint={`${label(focused.sample_id)} · ${i.t('cuppers')}: ${focused.scored_by}`}>
                <CupHeat stats={focused} layout={layout} myScore={myScoreFor(focused.sample_id)} />
              </Card>
              {graded && (
                <Card title={i.t('green_grading')} hint={`${label(focused.sample_id)} · Wolthers`}>
                  <GradingChart grading={graded} className="text-[13px] sm:text-[14px]" />
                </Card>
              )}
            </div>
          </>
        ) : (
          <Card title={i.t('defects_found')}>
            <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
              {results.samples.map((s) => (
                <li key={s.sample_id} className="min-w-0 space-y-2">
                  <button type="button" onClick={() => setFocus(s.sample_id)} className="block max-w-full truncate text-[13px] font-medium underline-offset-2 hover:underline">
                    {label(s.sample_id)}
                  </button>
                  <CupMap
                    cups={s.cups}
                    layout={layout}
                    unit="0.22em"
                    mine={new Set(myScoreFor(s.sample_id)?.cup_defects.map((d) => d.cup) ?? [])}
                  />
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Preferences results={results} samples={samples} people={people} />
        <CompanyTable results={results} samples={samples} />
      </div>
    </FlatCards.Provider>
  )
}
