'use client'

import { Fragment } from 'react'
import {
  canRadar, deviationStep, labelLines, radarGrid, radarPath, radarRows, radarXY, scalePos, valueRange, type AttributeRow,
} from '@/lib/calibration/attributes'
import { scaleValues } from '@/lib/calibration/forms'
import { defectBars, isGraded, screenBars, type Grading } from '@/lib/calibration/grading'
import type { CalibrationForm } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { useI18n } from './i18n-context'

/**
 * A lot's attributes, drawn by how the session was set up. A personal
 * calibration (each guest sees only themselves against the table) gets the
 * cupping radar: a band from the lowest to the highest score, the table
 * average, the Wolthers reference and you, with the numbers beside it. When
 * the whole table agreed to share, every cupper gets a row and every
 * attribute a cell, tinted by how far it sits from the reference. Then the
 * green grading, when Wolthers graded the lot: defects and screens back to
 * back, the rest on one line. Sized in em, so the TV and the phone set the
 * scale with their font size; the PDF draws the same.
 */

/** The English name under an attribute in Chinese and Japanese, small. */
export function EnglishName({ word, className }: { word: string; className?: string }) {
  const en = useI18n().formEn(word)
  return en ? <span className={cn('block text-[0.72em] font-normal leading-[1.2] text-muted-foreground', className)}>{en}</span> : null
}

/* ---------- personal: radar with the table's range ---------- */

const W = 380
const H = 242
const R = 88
const CX = W / 2
const CY = 126
const LABEL = 11.5
/** Axis text on a radar that shares the TV's lot slide with the flavors. */
const LABEL_COMPACT = 15

/** `label` is the axis text in viewBox units: larger where the radar is drawn small. */
function Radar({ rows, label = LABEL }: { rows: AttributeRow[]; label?: number }) {
  const i = useI18n()
  const n = rows.length
  const grid = radarGrid(n, R, CX, CY)
  const hi = radarPath(rows, (r) => valueRange(r)?.[1] ?? null, R, CX, CY)
  const lo = radarPath(rows, (r) => valueRange(r)?.[0] ?? null, R, CX, CY)
  const table = radarPath(rows, (r) => r.mean, R, CX, CY)
  const ref = radarPath(rows, (r) => r.host, R, CX, CY)
  const me = radarPath(rows, (r) => r.me, R, CX, CY)
  const line = { fill: 'none', strokeWidth: 2, strokeLinejoin: 'round' as const }
  // Larger text needs headroom for a two-line label on the top axis ("Fragrance/" "Aroma").
  const top = Math.max(0, (label - LABEL) * 2.4)
  return (
    <svg viewBox={`0 ${-top} ${W} ${H + top}`} className="block h-auto w-full text-[#333333] dark:text-foreground" role="img" aria-label={i.t('attribute_profile')}>
      {hi && lo && <path d={`${hi} ${lo}`} fillRule="evenodd" fill="currentColor" fillOpacity={0.1} />}
      {grid.rings.map((d, k) => <path key={k} d={d} fill="none" stroke="hsl(var(--border))" strokeWidth={1} />)}
      {grid.spokes.map(([x, y], k) => <line key={`s${k}`} x1={CX} y1={CY} x2={x} y2={y} stroke="hsl(var(--border))" strokeWidth={1} />)}
      {table && <path d={table} stroke="currentColor" {...line} />}
      {ref && <path d={ref} stroke="var(--cal-ref)" {...line} />}
      {me && <path d={me} stroke="var(--cal-you)" {...line} />}
      {rows.map((r, k) => {
        if (r.mean === null) return null
        const [x, y] = radarXY(k, n, scalePos(r, r.mean), R, CX, CY)
        return (
          <circle key={`v${k}`} cx={x} cy={y} r={3} fill="currentColor">
            <title>{`${i.form(r.attribute)} · ${i.t('table_average')}: ${i.num(r.mean)}`}</title>
          </circle>
        )
      })}
      {rows.map((r, k) => {
        const [x, y] = radarXY(k, n, 1, R + 8, CX, CY)
        const dx = x - CX
        const lines = labelLines(i.form(r.attribute))
        const en = i.formEn(r.attribute)
        const all = en ? [...lines, en] : lines
        const mid = Math.abs(dx) < R * 0.3
        const anchor = mid ? 'middle' : dx > 0 ? 'start' : 'end'
        const first = mid ? (y < CY ? y - 4 - (all.length - 1) * label * 1.15 : y + label) : y + label * 0.35 - ((all.length - 1) * label * 1.15) / 2
        return (
          <text key={`l${k}`} x={x} y={first} textAnchor={anchor} fontSize={label} className="fill-muted-foreground">
            {lines.map((l, j) => <tspan key={j} x={x} dy={j ? label * 1.15 : 0}>{l}</tspan>)}
            {en && <tspan x={x} dy={label * 1.1} fontSize={label * 0.74} fillOpacity={0.75}>{en}</tspan>}
          </text>
        )
      })}
    </svg>
  )
}

/* ---------- while cupping: your own scores ---------- */

const MW = 400
const MH = 300
const MR = 104
const MCX = MW / 2
const MCY = 152

/**
 * Your scores on the lot as you give them, for the wide screen beside the
 * attribute table: one shape in your colour, a dot on each attribute scored,
 * an unscored one resting at the centre. Each axis is named with your score.
 * Only attributes on the form's main scale take an axis (see radarRows).
 */
export function ScoreRadar({ form, scores, className }: { form: Pick<CalibrationForm, 'attributes'>; scores: Record<string, number | null>; className?: string }) {
  const i = useI18n()
  const rows: AttributeRow[] = radarRows(
    form.attributes
      .filter((a) => a.scale.type !== 'boolean')
      .map((a) => {
        const v = scaleValues(a.scale)
        const me = scores[a.attribute]
        return { attribute: a.attribute, scale: a.scale, lo: v[0] ?? 0, hi: v[v.length - 1] ?? 1, mean: null, host: null, me: typeof me === 'number' ? me : null, values: [] }
      }),
  )
  const n = rows.length
  if (n < 3) return null
  const grid = radarGrid(n, MR, MCX, MCY)
  const any = rows.some((r) => r.me !== null)
  const shape = any ? radarPath(rows, (r) => r.me ?? r.lo, MR, MCX, MCY) : null
  return (
    <svg viewBox={`0 0 ${MW} ${MH}`} className={cn('block h-auto w-full', className)} role="img" aria-label={i.t('attribute_profile')}>
      {grid.rings.map((d, k) => <path key={k} d={d} fill="none" stroke="hsl(var(--border))" strokeWidth={1} />)}
      {grid.spokes.map(([x, y], k) => <line key={`s${k}`} x1={MCX} y1={MCY} x2={x} y2={y} stroke="hsl(var(--border))" strokeWidth={1} />)}
      {shape && <path d={shape} fill="var(--cal-you)" fillOpacity={0.12} stroke="var(--cal-you)" strokeWidth={2} strokeLinejoin="round" />}
      {rows.map((r, k) => {
        if (r.me === null) return null
        const [x, y] = radarXY(k, n, scalePos(r, r.me), MR, MCX, MCY)
        return (
          <circle key={`v${k}`} cx={x} cy={y} r={4} fill="var(--cal-you)" stroke="hsl(var(--background))" strokeWidth={2}>
            <title>{`${i.form(r.attribute)}: ${i.num(r.me)}`}</title>
          </circle>
        )
      })}
      {rows.map((r, k) => {
        const [x, y] = radarXY(k, n, 1, MR + 10, MCX, MCY)
        const dx = x - MCX
        const en = i.formEn(r.attribute)
        const lines = [...labelLines(i.form(r.attribute)), ...(en ? [en] : [])]
        const all = r.me === null ? lines : [...lines, i.num(r.me)]
        const mid = Math.abs(dx) < MR * 0.3
        const anchor = mid ? 'middle' : dx > 0 ? 'start' : 'end'
        const first = mid ? (y < MCY ? y - 4 - (all.length - 1) * LABEL * 1.2 : y + LABEL) : y + LABEL * 0.35 - ((all.length - 1) * LABEL * 1.2) / 2
        return (
          <text key={`l${k}`} x={x} y={first} textAnchor={anchor} fontSize={LABEL}>
            {all.map((l, j) => (
              <tspan
                key={j}
                x={x}
                dy={j ? LABEL * 1.2 : 0}
                fontSize={en && j === lines.length - 1 ? LABEL * 0.78 : undefined}
                className={r.me !== null && j === all.length - 1 ? 'fill-foreground font-semibold' : 'fill-muted-foreground'}
              >
                {l}
              </tspan>
            ))}
          </text>
        )
      })}
    </svg>
  )
}

/** The numbers behind the radar: every scored attribute, off-scale ones too. */
function ValuesTable({ rows, compact = false }: { rows: AttributeRow[]; compact?: boolean }) {
  const i = useI18n()
  const hasRef = rows.some((r) => r.host !== null)
  const hasMe = rows.some((r) => r.me !== null)
  const th = 'px-[0.4em] pb-[0.35em] text-right font-medium'
  return (
    <table className="w-full text-[0.9em] tabular-nums">
      <thead className="text-[0.82em] text-muted-foreground">
        <tr className="border-b-[0.5px] border-border">
          <th className="pb-[0.35em]" />
          <th className={th}>{i.t('table_short')}</th>
          {hasRef && <th className={th}>Wolthers</th>}
          {hasMe && <th className={th}>{i.t('you')}</th>}
          <th className={cn(th, 'pr-0')}>{i.t('range')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const range = valueRange(r)
          return (
            <tr key={r.attribute} className="border-b-[0.5px] border-border">
              <td className={cn('pr-[0.4em] leading-[1.15]', compact ? 'py-[0.18em]' : 'py-[0.3em]')}>
                {i.form(r.attribute)}
                <EnglishName word={r.attribute} />
              </td>
              <td className="px-[0.4em] text-right font-semibold">{i.num(r.mean)}</td>
              {hasRef && <td className="px-[0.4em] text-right text-[var(--cal-ref)]">{i.num(r.host)}</td>}
              {hasMe && <td className="px-[0.4em] text-right font-semibold text-[var(--cal-you)]">{i.num(r.me)}</td>}
              <td className="whitespace-nowrap pl-[0.4em] text-right text-muted-foreground">{range ? `${i.num(range[0])}–${i.num(range[1])}` : '–'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function LineKey({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-[0.4em]">
      <span className={cn('h-[2px] w-[1.2em] rounded-full', className)} aria-hidden />
      {children}
    </span>
  )
}

/**
 * Personal calibration: the radar with the table's range, and the numbers.
 * `compact` keeps them side by side at any width, in tighter type: the TV's
 * lot slide, where they share the screen with the flavors. `numbers` off
 * leaves the radar alone, beside a table that already has them.
 */
export function AttributeRadar({ rows, compact = false, numbers = true, className }: { rows: AttributeRow[]; compact?: boolean; numbers?: boolean; className?: string }) {
  const i = useI18n()
  if (!rows.some((r) => r.values.length)) return <p className="text-muted-foreground">{i.t('no_scores')}</p>
  const axes = radarRows(rows)
  const radar = canRadar(axes)
  // Compact: the table as wide as its longest name, the radar in the rest, at
  // most about as tall as a table of seven attributes.
  const cols = compact ? 'grid-cols-[minmax(0,1fr)_auto]' : 'md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]'
  return (
    <div className={className}>
      <div className={cn('grid items-center', compact ? 'gap-[1em]' : 'gap-[1.2em]', radar && numbers && cols)}>
        {radar && (compact ? <div className="mx-auto w-full max-w-[16.5em]"><Radar rows={axes} label={LABEL_COMPACT} /></div> : <Radar rows={axes} />)}
        {(numbers || !radar) && <div className={cn(compact && 'text-[0.85em]')}><ValuesTable rows={rows} compact={compact} /></div>}
      </div>
      <div className={cn('flex flex-wrap gap-x-[1.1em] gap-y-[0.3em] text-muted-foreground', compact ? 'mt-[0.5em] text-[0.7em]' : 'mt-[0.8em] text-[0.8em]')}>
        <LineKey className="bg-[#333333] dark:bg-foreground">{i.t('table_average')}</LineKey>
        {rows.some((r) => r.host !== null) && <LineKey className="bg-[var(--cal-ref)]">{i.t('wolthers_reference')}</LineKey>}
        {rows.some((r) => r.me !== null) && <LineKey className="bg-[var(--cal-you)]">{i.t('you')}</LineKey>}
        {radar && (
          <span className="inline-flex items-center gap-[0.4em]">
            <span className="h-[0.6em] w-[1.2em] rounded-[2px] bg-foreground/10" aria-hidden />
            {i.t('lowest_to_highest')}
          </span>
        )}
      </div>
    </div>
  )
}

/* ---------- shared: every cupper against the reference ---------- */

export interface GridPerson {
  id: string
  /** Null or empty where names are not shown. */
  name: string | null
  company: string | null
  is_host: boolean
  is_me?: boolean
}

const CELL: Record<-2 | -1 | 0 | 1 | 2, string> = {
  [-2]: 'bg-[var(--cal-below)] text-white',
  [-1]: 'bg-[var(--cal-below-soft)]',
  0: 'bg-muted',
  1: 'bg-[var(--cal-above-soft)]',
  2: 'bg-[var(--cal-above)] text-white',
}

/** Guests by company then name, the Wolthers reference last: as the notes run. */
function gridOrder(a: GridPerson, b: GridPerson): number {
  if (a.is_host !== b.is_host) return a.is_host ? 1 : -1
  return (a.company ?? '￿').localeCompare(b.company ?? '￿') || (a.name ?? '').localeCompare(b.name ?? '')
}

/** Shared results: a row per cupper, a cell per attribute, tinted by distance from the reference. */
export function AttributeGrid({ rows, people, showNames = true, className }: { rows: AttributeRow[]; people: GridPerson[]; showNames?: boolean; className?: string }) {
  const i = useI18n()
  const scored = people.filter((p) => rows.some((r) => r.values.some((v) => v.by === p.id))).sort(gridOrder)
  if (!scored.length) return <p className="text-muted-foreground">{i.t('no_scores')}</p>
  const hasRef = rows.some((r) => r.host !== null)
  const valueOf = (r: AttributeRow, id: string) => r.values.find((v) => v.by === id)?.v ?? null
  // Columns wide enough for a one-word name ("Finalização"); a phone scrolls
  // sideways with the cuppers' names pinned.
  const cols = { gridTemplateColumns: `minmax(7.5em, 1.5fr) repeat(${rows.length}, minmax(4.4em, 1fr))` }
  const pin = 'max-sm:sticky max-sm:left-0 max-sm:z-[1] max-sm:bg-background'
  const who = (p: GridPerson) => {
    const name = showNames && p.name ? p.name : null
    const main = p.is_me ? (name ? `${name} · ${i.t('you')}` : i.t('you')) : name ?? p.company ?? '–'
    const sub = p.is_host ? i.t('wolthers_reference') : name || p.is_me ? p.company : null
    return { main, sub }
  }
  return (
    <div className={className}>
      <div className="overflow-x-auto">
        <div className="grid items-center gap-x-[0.2em] gap-y-[0.2em] tabular-nums" style={{ ...cols, minWidth: `${7.5 + rows.length * 4.6}em` }}>
          <span className={cn(pin, 'self-stretch')} />
          {rows.map((r) => (
            <span key={r.attribute} className="self-end pb-[0.2em] text-center text-[0.72em] leading-[1.2] text-muted-foreground [overflow-wrap:anywhere]">
              {labelLines(i.form(r.attribute)).map((l, j) => <span key={j} className="block">{l}</span>)}
              <EnglishName word={r.attribute} />
            </span>
          ))}
          {scored.map((p) => {
            const { main, sub } = who(p)
            return (
              <Fragment key={p.id}>
                <span className={cn(pin, 'flex min-w-0 flex-col justify-center self-stretch pr-[0.4em] leading-[1.2]')}>
                  <span className={cn('block truncate text-[0.88em]', p.is_me && 'font-semibold text-[var(--cal-you)]')}>{main}</span>
                  {sub && <span className="block truncate text-[0.7em] text-muted-foreground">{sub}</span>}
                </span>
                {rows.map((r) => {
                  const v = valueOf(r, p.id)
                  const tone = v === null ? 'bg-transparent text-muted-foreground' : p.is_host ? 'bg-[var(--cal-ref-soft)]' : CELL[deviationStep(v, r.host)]
                  return (
                    <span
                      key={r.attribute}
                      title={`${main} · ${i.form(r.attribute)}: ${i.num(v)}${r.host !== null ? ` (Wolthers ${i.num(r.host)})` : ''}`}
                      className={cn('grid h-[1.9em] place-items-center rounded-[0.3em] text-[0.88em] font-semibold', tone)}
                    >
                      {i.num(v)}
                    </span>
                  )
                })}
              </Fragment>
            )
          })}
          <span className={cn(pin, 'self-stretch pt-[0.5em] text-[0.88em] font-semibold leading-[1.2]')}>{i.t('table_average')}</span>
          {rows.map((r) => <span key={r.attribute} className="pt-[0.5em] text-center text-[0.88em] font-semibold">{i.num(r.mean)}</span>)}
          {hasRef && (
            <>
              <span className={cn(pin, 'self-stretch text-[0.88em] font-semibold leading-[1.2] text-[var(--cal-ref)]')}>{i.t('wolthers_reference')}</span>
              {rows.map((r) => <span key={r.attribute} className="text-center text-[0.88em] font-semibold text-[var(--cal-ref)]">{i.num(r.host)}</span>)}
            </>
          )}
        </div>
      </div>
      {hasRef && (
        <div className="mt-[0.8em] flex flex-wrap items-center gap-x-[0.5em] gap-y-[0.3em] text-[0.8em] text-muted-foreground">
          <span>{i.t('below_reference')}</span>
          <span className="flex gap-[0.15em]" aria-hidden>
            {([-2, -1, 0, 1, 2] as const).map((k) => <span key={k} className={cn('h-[0.75em] w-[1.6em] rounded-[2px]', CELL[k])} />)}
          </span>
          <span>{i.t('above_reference')}</span>
          <span className="basis-full sm:ml-[0.8em] sm:basis-auto">{i.t('deviation_hint')}</span>
        </div>
      )}
    </div>
  )
}

/* ---------- green grading: defects and screens back to back ---------- */

const BAR = 'h-[0.6em] shrink'

/**
 * Defects grow left from the centre line, named beside it; screens grow
 * right. Moisture, water activity, density, quakers and the aspects follow
 * on one line, then the grader's notes.
 */
export function GradingChart({ grading, className }: { grading: Grading; className?: string }) {
  const i = useI18n()
  if (!isGraded(grading)) return null
  const defects = defectBars(grading)
  const screens = screenBars(grading)
  const dMax = Math.max(1, ...defects.map(([, n]) => n))
  const sMax = Math.max(1, ...screens.map(([, p]) => p))
  const facts: [string, string][] = []
  if (grading.moisture !== null) facts.push([i.t('moisture'), `${i.num(grading.moisture, 1)}%`])
  if (grading.water_activity !== null) facts.push([i.t('water_activity'), i.num(grading.water_activity, 3)])
  if (grading.density !== null) facts.push([i.t('density'), `${i.num(grading.density, 0)} g/L`])
  if (grading.quakers !== null) facts.push([i.t('quakers'), i.num(grading.quakers, 0)])
  if (grading.green_aspect) facts.push([i.t('green_aspect'), i.form(grading.green_aspect)])
  if (grading.roast_aspect) facts.push([i.t('roast_aspect'), i.form(grading.roast_aspect)])
  const split = [
    grading.primary !== null ? `${i.t('primary')} ${i.num(grading.primary, 1)}` : null,
    grading.secondary !== null ? `${i.t('secondary')} ${i.num(grading.secondary, 1)}` : null,
    defects.length ? i.t('beans_in', { g: i.num(grading.sample_weight_g ?? 300, 0) }) : null,
  ].filter(Boolean).join(' · ')
  const halves = defects.length > 0 || screens.length > 0 || grading.total !== null
  return (
    <div className={className}>
      {halves && (
        <div className="grid grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)]">
          <div className="pr-[0.7em]">
            <p className="mb-[0.5em] text-right text-[0.78em] leading-[1.3] text-muted-foreground">
              <span className="whitespace-pre font-semibold text-foreground">
                {grading.total !== null ? i.t('defects_n_equiv', { n: i.num(grading.total, 1) }) : i.t('defects_equiv')}
              </span>
              {split && <span className="block">{split}</span>}
            </p>
            {/* One label column as wide as the longest name, so every bar starts at the same line. */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[0.4em] text-[0.85em]">
              {defects.map(([name, n]) => (
                <Fragment key={name}>
                  <span className="flex min-h-[1.45em] min-w-0 items-center justify-end gap-[0.3em]">
                    <span className="tabular-nums">{n}</span>
                    <span className={cn(BAR, 'rounded-l-[3px] bg-[var(--cal-defect)]')} style={{ width: `${(n / dMax) * 72}%`, minWidth: 2 }} />
                  </span>
                  <span className="max-w-[8.5em] leading-[1.15] text-muted-foreground">{i.defect(name)}</span>
                </Fragment>
              ))}
            </div>
          </div>
          <div className="bg-border" />
          <div className="pl-[0.7em]">
            <p className="mb-[0.5em] text-[0.78em] leading-[1.3] text-muted-foreground">
              <span className="font-semibold text-foreground">{i.t('screen_distribution')}</span>
              <span className="block">{i.t('pct_of_sample')}</span>
            </p>
            <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[0.5em] text-[0.85em]">
              {screens.map(([sieve, p]) => (
                <Fragment key={sieve}>
                  <span className="whitespace-nowrap text-muted-foreground">{sieve === 'below' ? i.t('below') : sieve}</span>
                  <span className="flex min-h-[1.45em] min-w-0 items-center gap-[0.3em]">
                    <span className={cn(BAR, 'rounded-r-[3px] bg-[var(--cal-bar)]')} style={{ width: `${(p / sMax) * 72}%`, minWidth: 2 }} />
                    <span className="tabular-nums">{i.num(p, 1)}%</span>
                  </span>
                </Fragment>
              ))}
            </div>
            {!screens.length && <p className="text-[0.85em] text-muted-foreground">–</p>}
          </div>
        </div>
      )}
      {facts.length > 0 && (
        <p className={cn('flex flex-wrap gap-y-[0.2em] text-[0.85em] leading-[1.4]', halves && 'mt-[0.8em] border-t-[0.5px] border-border pt-[0.6em]')}>
          {facts.map(([k, v], j) => (
            <span key={k} className="whitespace-nowrap">
              <span className="text-muted-foreground">{k} </span>
              <span className="font-semibold tabular-nums">{v}</span>
              {j < facts.length - 1 && <span className="mx-[0.6em] text-border" aria-hidden>|</span>}
            </span>
          ))}
        </p>
      )}
      {grading.notes && <p className="mt-[0.4em] text-[0.85em] leading-[1.4] text-muted-foreground">{grading.notes}</p>}
    </div>
  )
}
