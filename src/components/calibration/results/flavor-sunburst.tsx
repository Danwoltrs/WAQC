'use client'

import { useMemo, useState } from 'react'
import { CX, CY, NODES, R0, R1, VIEW, arcPathD } from '@/lib/cva/flavor-wheel-data'
import { useI18n } from '../i18n-context'

export interface FlavorSunburstProps {
  /** Every pick of the table (each a wheel path), one entry per pick. */
  picks: string[][]
  /** Picks of the viewer, outlined on the wheel. */
  mine?: string[][]
  size?: number
}

const GAP = 0.004

/**
 * The SCA wheel as the table filled it in. Each wedge keeps the wheel's own
 * colour (its identity) and grows from faint to full with the number of
 * cuppers who named it or anything under it. Tap or hover a wedge for its
 * name and count; the ranked list beside it carries the same numbers as text.
 */
export function FlavorSunburst({ picks, mine = [], size = 320 }: FlavorSunburstProps) {
  const i = useI18n()
  const [focus, setFocus] = useState<string | null>(null)

  const { counts, max } = useMemo(() => {
    const c = new Map<string, number>()
    for (const p of picks) {
      for (let k = 1; k <= p.length; k++) {
        const key = p.slice(0, k).join('>')
        c.set(key, (c.get(key) ?? 0) + 1)
      }
    }
    // The scale is set by the leaves and subcategories, so a family's roll-up does not wash them out.
    let m = 0
    for (const n of NODES) if (n.ring !== 1) m = Math.max(m, c.get(n.path.join('>')) ?? 0)
    return { counts: c, max: Math.max(1, m) }
  }, [picks])

  const mineKeys = useMemo(() => new Set(mine.map((p) => p.join('>'))), [mine])
  const familyMax = Math.max(1, ...NODES.filter((n) => n.ring === 1).map((n) => counts.get(n.path.join('>')) ?? 0))
  const focused = focus ? NODES.find((n) => n.path.join('>') === focus) : null

  return (
    <figure className="flex flex-col items-center">
      <svg viewBox={`0 0 ${VIEW} ${VIEW}`} width={size} height={size} role="img" aria-label={i.t('flavors_found')} className="max-w-full touch-manipulation">
        {NODES.map((n) => {
          const key = n.path.join('>')
          const count = counts.get(key) ?? 0
          const scale = n.ring === 1 ? count / familyMax : count / max
          const opacity = count === 0 ? 0.1 : 0.28 + 0.72 * Math.min(1, scale)
          const d = arcPathD(n.r0, n.r1, n.a0 + GAP, n.a1 - GAP)
          const isMine = mineKeys.has(key)
          return (
            <path
              key={key}
              d={d}
              fill={n.color}
              fillOpacity={opacity}
              stroke={isMine ? 'var(--cal-you)' : focus === key ? 'hsl(var(--foreground))' : 'none'}
              strokeWidth={isMine || focus === key ? 2.2 : 0}
              onPointerEnter={() => setFocus(key)}
              onClick={() => setFocus((f) => (f === key ? null : key))}
              className="cursor-pointer"
            >
              <title>{`${n.path.map((p) => i.wheel(p)).join(' / ')}: ${count}`}</title>
            </path>
          )
        })}
        {NODES.filter((n) => n.ring === 1).map((n) => {
          const count = counts.get(n.path.join('>')) ?? 0
          const mid = (n.a0 + n.a1) / 2
          const r = (R0 + R1) / 2
          let deg = (mid * 180) / Math.PI
          if (deg > 90 && deg < 270) deg += 180
          const x = CX + Math.cos(mid) * r
          const y = CY + Math.sin(mid) * r
          const name = i.wheel(n.name)
          const lines = name.includes('/') ? [name.slice(0, name.indexOf('/') + 1), name.slice(name.indexOf('/') + 1)] : [name]
          return (
            <text key={n.name} x={x} y={y} transform={`rotate(${deg} ${x} ${y})`} textAnchor="middle" dominantBaseline="middle" fontSize={8.5} fontWeight={700} fill={count ? '#fff' : 'currentColor'} opacity={count ? 1 : 0.45} pointerEvents="none">
              {lines.length === 1 ? lines[0] : lines.map((l, k) => <tspan key={k} x={x} dy={k === 0 ? '-0.5em' : '1.05em'}>{l}</tspan>)}
            </text>
          )
        })}
        <circle cx={CX} cy={CY} r={R0 - 2} className="fill-background" />
        <text x={CX} y={CY - 6} textAnchor="middle" fontSize={26} fontWeight={600} className="fill-foreground">{picks.length}</text>
        <text x={CX} y={CY + 16} textAnchor="middle" fontSize={9} className="fill-muted-foreground">{i.t('aromas_flavors')}</text>
      </svg>
      <figcaption className="mt-2 min-h-[20px] text-center text-[13px]" aria-live="polite">
        {focused ? (
          <>
            <span className="font-medium">{focused.path.map((p) => i.wheel(p)).join(' › ')}</span>
            <span className="text-muted-foreground"> · {counts.get(focus!) ?? 0}</span>
          </>
        ) : (
          <span className="text-muted-foreground">{i.t('flavors_hint')}</span>
        )}
      </figcaption>
    </figure>
  )
}
