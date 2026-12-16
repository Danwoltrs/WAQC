'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Table2, BarChart3 } from 'lucide-react'
import type { Results, SampleStats } from '@/lib/calibration/stats'
import { defectKind, scaleValues } from '@/lib/calibration/forms'
import type { CalibrationForm, CupLayout, ScoreRow } from '@/lib/calibration/types'
import { CupRows } from '../cup-rows'
import { cn } from '@/lib/utils'
import { agreementRows } from '@/lib/calibration/agreement'
import { AgreementList } from '../agreement-chart'
import { SampleTabs } from '../sample-tabs'
import { useI18n } from '../i18n-context'
import { FlavorSunburst } from './flavor-sunburst'

export interface ResultsSample {
  id: string
  position: number
  name: string
  hidden?: boolean
}

export interface ResultsPerson {
  id: string
  /** Shown on the staff presentation only; null on a guest's phone. */
  name: string | null
  company: string | null
  is_host: boolean
  is_me: boolean
}

export interface ResultsViewProps {
  results: Results
  form: CalibrationForm
  cups: number
  /** How the cups stand on the table; the cup chart mirrors it. */
  layout: CupLayout
  samples: ResultsSample[]
  people: ResultsPerson[]
  /** The viewer's own scores (guest), to mark "you" on every chart. */
  myScores?: ScoreRow[]
  mode: 'guest' | 'staff'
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

/** Each lot on one row: every cupper a dot, the table mean a tick, the reference a diamond, you a ring. */
function ScoreStrip({ results, samples, people, mode }: Pick<ResultsViewProps, 'results' | 'samples' | 'people' | 'mode'>) {
  const i = useI18n()
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null)
  const [table, setTable] = useState(false)
  const personOf = new Map(people.map((p) => [p.id, p] as const))
  const me = people.find((p) => p.is_me)
  const all = results.samples.flatMap((s) => s.totals.map((t) => t.total))
  const domain = niceDomain(all, results.total_range)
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
  const hasRef = results.samples.some((s) => s.host_mean !== null)

  return (
    <Card
      title={i.t('scores_by_sample')}
      hint={i.t('scores_by_sample_hint')}
      aside={
        <button type="button" onClick={() => setTable((v) => !v)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-[0.5px] border-border" aria-label={table ? 'Chart' : 'Table'} aria-pressed={table}>
          {table ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
        </button>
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
              {results.samples.map((s) => (
                <tr key={s.sample_id} className="border-t-[0.5px] border-border">
                  <td className="max-w-[180px] truncate py-1.5 pr-2">{label(s)}</td>
                  <td className="px-2 font-semibold">{i.num(s.mean)}</td>
                  <td className="px-2">{i.num(s.sd)}</td>
                  <td className="px-2">{s.min === null ? '–' : `${i.num(s.min)}–${i.num(s.max)}`}</td>
                  <td className="px-2">{s.n}</td>
                  {hasRef && <td className="px-2">{i.num(s.host_mean)}</td>}
                  {me && <td className="px-2">{i.num(s.totals.find((t) => t.participant_id === me.id)?.total)}</td>}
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
            {results.samples.map((s, r) => {
              const cy = top + r * rowH + labelH + (rowH - labelH) / 2
              const mine = me ? s.totals.find((t) => t.participant_id === me.id) : undefined
              return (
                <g key={s.sample_id}>
                  {stacked ? (
                    <text x={0} y={cy - 17} fontSize={12.5} fontWeight={500} className="fill-foreground">{truncate(label(s), Math.floor(W / 7.5))}</text>
                  ) : (
                    <text x={0} y={cy} dominantBaseline="middle" fontSize={12.5} className="fill-foreground">{truncate(label(s), 21)}</text>
                  )}
                  {s.min !== null && <line x1={x(s.min)} x2={x(s.max!)} y1={cy} y2={cy} stroke="currentColor" strokeOpacity={0.18} strokeWidth={2} strokeLinecap="round" />}
                  {s.totals.map((t, k) => {
                    const p = personOf.get(t.participant_id)
                    if (p?.is_me) return null
                    const jitter = ((k % 5) - 2) * 3
                    const who = mode === 'staff' && p?.name ? `${p.name}${p.company ? ` (${p.company})` : ''}` : p?.company ?? i.t('cuppers')
                    return (
                      <circle
                        key={t.participant_id}
                        cx={x(t.total)}
                        cy={cy + jitter}
                        r={5}
                        fill="var(--cal-dot)"
                        stroke="hsl(var(--card))"
                        strokeWidth={1.5}
                        onPointerEnter={() => setTip({ x: x(t.total), y: cy + jitter, text: `${who}: ${i.num(t.total)}` })}
                        onClick={() => setTip({ x: x(t.total), y: cy + jitter, text: `${who}: ${i.num(t.total)}` })}
                      />
                    )
                  })}
                  {s.mean !== null && <rect x={x(s.mean) - 1.5} y={cy - 13} width={3} height={26} rx={1.5} className="fill-foreground" onPointerEnter={() => setTip({ x: x(s.mean!), y: cy - 13, text: `${i.t('table_average')}: ${i.num(s.mean)}` })} />}
                  {s.host_mean !== null && (
                    <rect x={x(s.host_mean) - 5.5} y={cy - 5.5} width={11} height={11} transform={`rotate(45 ${x(s.host_mean)} ${cy})`} fill="var(--cal-ref)" stroke="hsl(var(--card))" strokeWidth={1.5}
                      onPointerEnter={() => setTip({ x: x(s.host_mean!), y: cy, text: `${i.t('wolthers_reference')}: ${i.num(s.host_mean)}` })} />
                  )}
                  {mine && (
                    <circle cx={x(mine.total)} cy={cy} r={7.5} fill="none" stroke="var(--cal-you)" strokeWidth={3}
                      onPointerEnter={() => setTip({ x: x(mine.total), y: cy, text: `${i.t('you')}: ${i.num(mine.total)}` })} />
                  )}
                  <text x={W - right + 10} y={cy} dominantBaseline="middle" fontSize={12} className="fill-foreground tabular-nums">
                    <tspan fontWeight={600}>{i.num(s.mean, 1)}</tspan>
                    <tspan className="fill-muted-foreground" fontSize={11}>{s.sd !== null ? ` ±${i.num(s.sd, 1)}` : ''}</tspan>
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

/** Guest: how close they sat to the table. Staff: every cupper, closest first. */
function CalibrationSummary({ results, people, mode }: Pick<ResultsViewProps, 'results' | 'people' | 'mode'>) {
  const i = useI18n()
  const me = people.find((p) => p.is_me)
  const byId = new Map(results.participants.map((p) => [p.participant_id, p] as const))
  if (mode === 'guest') {
    const mine = me ? byId.get(me.id) : undefined
    if (!mine || mine.mean_abs_dev === null) return null
    const bias = mine.bias ?? 0
    const sentence = Math.abs(bias) < 0.25 ? i.t('bias_even') : bias > 0 ? i.t('bias_higher', { n: i.num(Math.abs(bias), 1) }) : i.t('bias_lower', { n: i.num(Math.abs(bias), 1) })
    return (
      <Card title={i.t('your_calibration')}>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-[32px] font-semibold leading-none tabular-nums">{i.num(mine.mean_abs_dev, 1)}</p>
            <p className="mt-1 text-[12px] text-muted-foreground">{i.t('distance_from_table')}</p>
          </div>
          {mine.host_abs_dev !== null && (
            <div>
              <p className="text-[32px] font-semibold leading-none tabular-nums text-[var(--cal-ref)]">{i.num(mine.host_abs_dev, 1)}</p>
              <p className="mt-1 text-[12px] text-muted-foreground">{i.t('distance_from_reference')}</p>
            </div>
          )}
        </div>
        <p className="mt-3 text-[13px]">{sentence}</p>
      </Card>
    )
  }
  const rows = people
    .map((p) => ({ p, s: byId.get(p.id) }))
    .filter((r) => r.s && r.s.scored > 0)
    .sort((a, b) => (a.s!.mean_abs_dev ?? 99) - (b.s!.mean_abs_dev ?? 99))
  if (!rows.length) return null
  const maxDev = Math.max(1, ...rows.map((r) => r.s!.mean_abs_dev ?? 0))
  return (
    <Card title="Calibration by cupper" hint="Average distance of each cupper's totals from the mean of the others. Closest to the table first.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[13px] tabular-nums">
          <thead className="text-left text-[11px] text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-2 font-medium">Cupper</th>
              <th className="px-2 font-medium">Company</th>
              <th className="px-2 font-medium">Lots</th>
              <th className="w-[30%] px-2 font-medium">Distance from table</th>
              <th className="px-2 font-medium">Bias</th>
              <th className="px-2 font-medium">From reference</th>
              <th className="px-2 font-medium">Cups flagged</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, s }) => (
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
                <td className="px-2">{s!.bias === null ? '–' : `${s!.bias > 0 ? '+' : ''}${i.num(s!.bias, 2)}`}</td>
                <td className="px-2">{i.num(s!.host_abs_dev, 2)}</td>
                <td className="px-2">{s!.cups_flagged}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Per attribute: the table mean with its spread, the reference and you, each on the attribute's own scale. */
function AttributeProfile({ stats, form, myScore }: { stats: SampleStats; form: CalibrationForm; myScore?: ScoreRow }) {
  const i = useI18n()
  const rows = form.attributes.filter((a) => a.scale.type !== 'boolean')
  if (!stats.attributes.some((a) => a.n > 0)) return <p className="text-[13px] text-muted-foreground">{i.t('no_scores')}</p>
  return (
    <div className="space-y-3">
      {rows.map((a) => {
        const st = stats.attributes.find((x) => x.attribute === a.attribute)
        const vals = scaleValues(a.scale)
        const lo = vals[0]
        const hi = vals[vals.length - 1]
        const pct = (v: number) => `${((v - lo) / (hi - lo || 1)) * 100}%`
        const mine = myScore?.attributes[a.attribute]
        const wordOf = (v: number | null | undefined) =>
          a.scale.type === 'wording' && typeof v === 'number'
            ? i.form([...a.scale.options].sort((x, y) => Math.abs(x.value - v) - Math.abs(y.value - v))[0]?.label ?? '')
            : null
        return (
          <div key={a.attribute}>
            <div className="mb-1 flex items-baseline justify-between text-[13px]">
              <span className="font-medium">{i.form(a.attribute)}</span>
              <span className="tabular-nums">
                <span className="font-semibold">{i.num(st?.mean ?? null)}</span>
                {wordOf(st?.mean) && <span className="text-muted-foreground"> · {wordOf(st?.mean)}</span>}
              </span>
            </div>
            <div className="relative h-5">
              <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-muted" />
              {st?.mean != null && st.sd != null && (
                <div className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-foreground/15" style={{ left: pct(Math.max(lo, st.mean - st.sd)), width: `calc(${pct(Math.min(hi, st.mean + st.sd))} - ${pct(Math.max(lo, st.mean - st.sd))})` }} />
              )}
              {st?.mean != null && <div className="absolute top-1/2 h-5 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground" style={{ left: pct(st.mean) }} title={`${i.t('table_average')}: ${i.num(st.mean)}`} />}
              {st?.host != null && <div className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-[var(--cal-ref)] ring-2 ring-card" style={{ left: pct(st.host) }} title={`${i.t('wolthers_reference')}: ${i.num(st.host)}`} />}
              {typeof mine === 'number' && <div className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-[var(--cal-you)]" style={{ left: pct(mine) }} title={`${i.t('you')}: ${i.num(mine)}`} />}
            </div>
            <div className="flex justify-between text-[10px] text-muted-foreground tabular-nums"><span>{i.num(lo)}</span><span>{i.num(hi)}</span></div>
          </div>
        )
      })}
    </div>
  )
}

/** The cups of one lot: how many cuppers marked each, and with what. */
function CupHeat({ stats, form, layout, n, myScore }: { stats: SampleStats; form: CalibrationForm; layout: CupLayout; n: number; myScore?: ScoreRow }) {
  const i = useI18n()
  const defOf = new Map(form.defects.map((d) => [d.name, d] as const))
  const byCup = new Map(stats.cups.map((c) => [c.cup, c] as const))
  return (
    <div className="space-y-4">
      <CupRows cups={stats.cups.length} layout={layout} gap={8} min={44} max={64}>
        {(cup) => {
          const c = byCup.get(cup)!
          const share = n ? c.flagged / n : 0
          const mine = myScore?.cup_defects.find((d) => d.cup === c.cup)
          return (
            <div
              className={cn('flex h-full w-full flex-col items-center justify-center rounded-full text-[12px] tabular-nums', mine && 'ring-[3px] ring-[var(--cal-you)]')}
              style={{ background: c.flagged ? `rgba(239, 68, 68, ${0.15 + 0.75 * share})` : undefined, border: c.flagged ? undefined : '1.5px solid hsl(var(--border))' }}
              title={c.defects.map((d) => `${i.defect(d.defect)} ×${d.count}`).join(', ')}
            >
              <span className="text-[10px] opacity-70">{i.t('cup_n', { n: c.cup })}</span>
              <span className={cn('text-[16px] font-semibold', share > 0.5 && 'text-white')}>{c.flagged}</span>
            </div>
          )
        }}
      </CupRows>
      {stats.defects.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{i.t('no_defects')}</p>
      ) : (
        <ul className="space-y-1.5 text-[13px]">
          {stats.defects.map((d) => {
            const def = defOf.get(d.defect)
            const kind = defectKind(def, d.mean_intensity)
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
  const max = Math.max(1, ...results.ranking.map((r) => r.points))
  const name = (id: string) => {
    const s = samples.find((x) => x.id === id)
    return s ? (s.hidden || !s.name ? i.t('sample_n', { n: s.position }) : `${s.position}. ${s.name}`) : ''
  }
  void people
  return (
    <Card title={i.t('preferred_lots')} hint={i.t('voters', { n: results.voters })}>
      <ol className="space-y-2">
        {results.ranking.map((r, k) => (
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
                  const delta = v?.mean != null && s.mean != null ? v.mean - s.mean : null
                  return (
                    <td key={s.sample_id} className="px-2 text-right">
                      {i.num(v?.mean ?? null, 1)}
                      {delta !== null && Math.abs(delta) >= 0.05 && <span className="ml-1 text-[10px] text-muted-foreground">{delta > 0 ? '+' : '−'}{i.num(Math.abs(delta), 1)}</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr className="border-t border-border font-semibold">
              <td className="py-1.5 pr-2">{i.t('table_average')}</td>
              {results.samples.map((s) => <td key={s.sample_id} className="px-2 text-right">{i.num(s.mean, 1)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Staff: the classic calibration sheet, every cupper against every lot, shaded by distance from the lot's mean. */
function StaffMatrix({ results, samples, people }: Pick<ResultsViewProps, 'results' | 'samples' | 'people'>) {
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
                  const delta = t && s.mean !== null ? t.total - s.mean : null
                  return (
                    <td key={s.sample_id} className="px-2 py-1 text-right" style={delta !== null ? { background: shade(delta) } : undefined}>
                      {t ? t.total.toFixed(2).replace(/\.?0+$/, '') : '–'}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr className="border-t border-border font-semibold">
              <td className="py-1.5 pr-2">Mean</td>
              {results.samples.map((s) => <td key={s.sample_id} className="px-2 text-right">{s.mean === null ? '–' : s.mean.toFixed(2)}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  )
}

export function ResultsView({ results, form, cups, layout, samples, people, myScores = [], mode }: ResultsViewProps) {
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
  const label = (id: string) => {
    const s = samples.find((x) => x.id === id)
    return s ? (s.hidden || !s.name ? i.t('sample_n', { n: s.position }) : s.name) : ''
  }

  return (
    <FlatCards.Provider value={mode === 'guest'}>
      <div className="cal-viz space-y-3 sm:space-y-4">
        <CalibrationSummary results={results} people={people} mode={mode} />
        <ScoreStrip results={results} samples={samples} people={people} mode={mode} />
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
          <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
            <Card title={i.t('attribute_profile')} hint={label(focused.sample_id)}>
              <AttributeProfile stats={focused} form={form} myScore={myScoreFor(focused.sample_id)} />
              <div className="mt-3"><Legend hasRef={focused.host_mean !== null} hasMe={!!myScoreFor(focused.sample_id)} /></div>
            </Card>
            <Card title={i.t('defects_found')} hint={`${label(focused.sample_id)} · ${i.t('cuppers')}: ${focused.scored_by}`}>
              <CupHeat stats={focused} form={form} layout={layout} n={focused.scored_by} myScore={myScoreFor(focused.sample_id)} />
            </Card>
          </div>
        ) : (
          <Card title={i.t('defects_found')}>
            {results.samples.every((s) => s.defects.length === 0) ? (
              <p className="text-[13px] text-muted-foreground">{i.t('no_defects')}</p>
            ) : (
              <ul className="space-y-2 text-[13px]">
                {results.samples.filter((s) => s.defects.length).map((s) => (
                  <li key={s.sample_id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <button type="button" onClick={() => setFocus(s.sample_id)} className="font-medium underline-offset-2 hover:underline">{label(s.sample_id)}</button>
                    <span className="text-muted-foreground">
                      {s.defects.map((d) => `${i.defect(d.defect)} (${d.cups})`).join(', ')} · {i.t('cups_flagged')}: {s.cups.filter((c) => c.flagged > 0).length}/{cups}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        <Preferences results={results} samples={samples} people={people} />
        <CompanyTable results={results} samples={samples} />
      </div>
    </FlatCards.Provider>
  )
}
