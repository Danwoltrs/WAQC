'use client'

import { Fragment, useMemo } from 'react'
import { CUP_CLEAN, CUP_CLEAN_EDGE, CUP_REJECTED, cupMapGeometry, cupParts, cuppersPrefix } from '@/lib/calibration/cup-map'
import type { CupLayout } from '@/lib/calibration/types'
import { useI18n } from './i18n-context'

export interface CupMapProps {
  cups: { cup: number; flagged: number; defects: { defect: string; intensities: number[]; by?: string[] }[] }[]
  layout: CupLayout
  /** CSS length of one unit (a cup is 10): em on the TV, px on phones. */
  unit?: string
  /** Cups the reader rejected themselves: ringed. */
  mine?: Set<number>
  /** With the names shown: each cupper's name by id, put under the words they used. */
  who?: Map<string, string>
  className?: string
}

/**
 * The cups of a lot as they stood on the table: green when nobody rejected
 * them, red with how many cuppers when someone did. Past the cups, side by
 * side, a label for each rejected cup joined to it by a thin line: every word
 * used on it, one per line, after how many cuppers named it ("2×"), then each
 * cupper's intensity; with the names shown, who gave each, under the word.
 */
export function CupMap({ cups, layout, unit = '0.2em', mine, who, className }: CupMapProps) {
  const i = useI18n()
  const g = useMemo(
    () => cupMapGeometry(cups.map((c) => ({ cup: c.cup, flagged: c.flagged, parts: cupParts(c.defects, i.defect, who) })), layout),
    [cups, layout, i, who],
  )
  const summary = g.callouts.length
    ? g.callouts
        .slice()
        .sort((a, b) => a.cup - b.cup)
        .map((c) => `${i.t('cup_n', { n: c.cup })}: ${c.label}`)
        .join('; ')
    : i.t('no_defects')
  const u = (n: number) => `calc(${n} * ${unit})`

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${g.width} ${g.height}`}
        role="img"
        aria-label={summary}
        className="block h-auto max-w-full overflow-visible text-foreground"
        style={{ width: u(g.width) }}
      >
        {g.callouts.map((c) => (
          <path key={`l${c.cup}`} d={c.path} fill="none" stroke="hsl(var(--muted-foreground))" strokeOpacity={0.75} strokeWidth={0.3} strokeLinecap="round" />
        ))}
        {g.cups.map((c) => (
          <g key={c.cup}>
            {mine?.has(c.cup) && <circle cx={c.x} cy={c.y} r={g.r + 1.1} fill="none" stroke="var(--cal-you)" strokeWidth={0.8} />}
            <circle
              cx={c.x}
              cy={c.y}
              r={c.flagged ? g.r : g.r - 0.3}
              fill={c.flagged ? CUP_REJECTED : CUP_CLEAN}
              stroke={c.flagged ? 'none' : CUP_CLEAN_EDGE}
              strokeWidth={c.flagged ? 0 : 0.6}
            />
            {c.flagged > 0 && (
              <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize={g.r * 1.05} fontWeight={700} fill="#ffffff" className="tabular-nums">
                {c.flagged}
              </text>
            )}
          </g>
        ))}
        {g.callouts.map((c) => (
          <g key={`t${c.cup}`}>
            <circle cx={c.dot[0]} cy={c.dot[1]} r={0.75} fill="hsl(var(--muted-foreground))" />
            {c.lines.map((l, k) => {
              // on one baseline: the smaller "2×" and the word, their capitals centred on the line
              const base = l.y + g.font * 0.35
              return (
                <g key={k}>
                  <text x={c.prefix} y={base} textAnchor="end" fontSize={g.prefixFont} fontWeight={700} fill="currentColor" fillOpacity={0.75} className="tabular-nums">
                    {cuppersPrefix(l.part)}
                  </text>
                  <text x={l.x} y={base} fontSize={g.font} fontWeight={500} fill="currentColor" style={{ whiteSpace: 'pre' }}>
                    {l.part.name}
                    {!l.part.who && <tspan fontWeight={700} fill={CUP_REJECTED} className="tabular-nums">{` ${l.part.intensities.join(' ')}`}</tspan>}
                  </text>
                </g>
              )
            })}
            {/* who named the word, each with their intensity */}
            {c.who.map((l, k) => (
              <text key={`w${k}`} x={l.x} y={l.y + g.whoFont * 0.35} fontSize={g.whoFont} fill="hsl(var(--muted-foreground))" style={{ whiteSpace: 'pre' }}>
                {l.items.map((it, n) => (
                  <Fragment key={n}>
                    {n > 0 && ' · '}
                    {`${it.name} `}
                    <tspan fontWeight={700} fill={CUP_REJECTED} className="tabular-nums">{it.intensity}</tspan>
                  </Fragment>
                ))}
              </text>
            ))}
          </g>
        ))}
      </svg>
      {g.callouts.length > 0 && (
        <p className="mt-[0.4em] flex flex-wrap items-center gap-x-[1.2em] gap-y-1 text-muted-foreground" style={{ fontSize: u(3.4) }} aria-hidden>
          <span className="inline-flex items-center gap-[0.4em]">
            <span className="inline-flex shrink-0 items-center justify-center rounded-full font-bold leading-none text-white" style={{ width: '1.5em', height: '1.5em', background: CUP_REJECTED, fontSize: '0.8em' }}>2</span>
            {i.t('cuppers')}
          </span>
          <span className="inline-flex items-center gap-[0.4em]">
            <span className="font-bold tabular-nums" style={{ color: CUP_REJECTED }}>4</span>
            {i.t('intensity')}
          </span>
        </p>
      )}
    </div>
  )
}
