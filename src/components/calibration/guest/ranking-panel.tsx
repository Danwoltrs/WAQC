'use client'

import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'
import type { GuestSample } from './sample-panel'

export interface RankingPanelProps {
  samples: GuestSample[]
  order: string[]
  note: string
  onChange: (order: string[]) => void
  onNote: (note: string) => void
  readOnly: boolean
}

export function sampleTitle(s: GuestSample, t: (k: 'sample_n', v: { n: number }) => string): string {
  return s.hidden || !s.name ? t('sample_n', { n: s.position }) : s.name
}

/**
 * The guest's preferred lots, best first. Tap a lot to append it; the ranked
 * list moves with arrows (no drag: reliable with a thumb, and accessible).
 */
export function RankingPanel({ samples, order, note, onChange, onNote, readOnly }: RankingPanelProps) {
  const i = useI18n()
  const byId = new Map(samples.map((s) => [s.id, s] as const))
  const ranked = order.map((id) => byId.get(id)).filter(Boolean) as GuestSample[]
  const unranked = samples.filter((s) => !order.includes(s.id))

  const move = (idx: number, dir: -1 | 1) => {
    const j = idx + dir
    if (j < 0 || j >= order.length) return
    const next = [...order]
    ;[next[idx], next[j]] = [next[j], next[idx]]
    onChange(next)
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[18px] font-semibold">{i.t('ranking_title')}</h2>
        <p className="text-[13px] text-muted-foreground">{i.t('ranking_hint')}</p>
      </div>

      <section className="rounded-[20px] border-[0.5px] border-border bg-card p-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{i.t('ranked')}</h3>
          {ranked.length > 0 && !readOnly && (
            <button type="button" onClick={() => onChange([])} className="text-[13px] text-muted-foreground underline-offset-2 hover:underline">{i.t('clear_ranking')}</button>
          )}
        </div>
        {ranked.length === 0 ? (
          <p className="px-1 py-3 text-[13px] text-muted-foreground">{i.t('not_ranked')}</p>
        ) : (
          <ol className="space-y-1.5">
            {ranked.map((s, idx) => (
              <li key={s.id} className="flex items-center gap-2 rounded-[14px] bg-background p-2 ring-[0.5px] ring-border">
                <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-semibold', idx === 0 ? 'bg-[#556b2f] text-white' : 'bg-muted')}>{idx + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{sampleTitle(s, i.t)}</span>
                  {!s.hidden && s.name && <span className="block text-[11px] text-muted-foreground">{i.t('sample_n', { n: s.position })}</span>}
                </span>
                {!readOnly && (
                  <span className="flex shrink-0 gap-1">
                    <button type="button" aria-label={i.t('move_up')} disabled={idx === 0} onClick={() => move(idx, -1)} className="grid h-10 w-10 place-items-center rounded-full border-[0.5px] border-border disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" aria-label={i.t('move_down')} disabled={idx === ranked.length - 1} onClick={() => move(idx, 1)} className="grid h-10 w-10 place-items-center rounded-full border-[0.5px] border-border disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                    <button type="button" aria-label={i.t('remove')} onClick={() => onChange(order.filter((x) => x !== s.id))} className="grid h-10 w-10 place-items-center rounded-full text-muted-foreground"><X className="h-4 w-4" /></button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {unranked.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {unranked.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={readOnly}
              onClick={() => onChange([...order, s.id])}
              className="min-h-[56px] rounded-[14px] border-[0.5px] border-dashed border-border bg-background px-3 py-2 text-left disabled:opacity-50"
            >
              <span className="block truncate text-[14px] font-medium">{sampleTitle(s, i.t)}</span>
              {!s.hidden && s.name && <span className="block text-[11px] text-muted-foreground">{i.t('sample_n', { n: s.position })}</span>}
            </button>
          ))}
        </div>
      )}

      <label className="block">
        <span className="mb-1 block text-[13px] text-muted-foreground">{i.t('ranking_note')}</span>
        <textarea
          value={note}
          disabled={readOnly}
          onChange={(e) => onNote(e.target.value)}
          rows={3}
          maxLength={1000}
          className="w-full rounded-[12px] border-[0.5px] border-border bg-background p-3 text-[16px] outline-none focus:ring-2 focus:ring-[#556b2f]/40"
        />
      </label>
    </div>
  )
}
