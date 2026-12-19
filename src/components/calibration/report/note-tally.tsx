'use client'

import { useMemo } from 'react'
import { PALETTE } from '@/components/cupping/cva/wheel/palette'
import { noteTerms, sameNotes, tallyTerms, type NoteTerm } from '@/lib/calibration/note-terms'
import type { ReportNote } from '@/lib/calibration/report'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'

/** One term: what it is, a dot per cupper who wrote it, how many. */
function TallyRow({ term }: { term: NoteTerm }) {
  const fill = (term.family && PALETTE.get(term.family)?.fill) || 'hsl(var(--foreground) / 0.78)'
  // a dot each, smaller once there are many
  const size = term.cuppers <= 7 ? 0.58 : Math.max(0.3, 4.2 / term.cuppers)
  return (
    <li className="contents">
      <span className="truncate font-semibold">{term.label}</span>
      <span className="flex items-center" style={{ gap: `${size * 0.38}em` }} aria-hidden>
        {Array.from({ length: term.cuppers }, (_, k) => (
          <span key={k} className="shrink-0 rounded-full" style={{ width: `${size}em`, height: `${size}em`, background: fill }} />
        ))}
      </span>
      <span className="text-right tabular-nums text-muted-foreground">{term.cuppers}</span>
    </li>
  )
}

/**
 * What the table wrote, as a tally: every term with a dot per cupper who
 * wrote it, the same word counted once in whatever language or form it was
 * written, flavours (in their wheel family's colour) beside body, acidity,
 * finish and the rest. Terms written once are listed underneath, then any
 * note more than one cupper wrote word for word.
 */
export function NoteTally({ notes, columns, rows, quotes = true, className }: { notes: ReportNote[]; columns: 1 | 2; rows: number; quotes?: boolean; className?: string }) {
  const i = useI18n()
  const { flavors, others, rest } = useMemo(() => tallyTerms(noteTerms(notes, i.locale), rows), [notes, i.locale, rows])
  if (!notes.length) return <p className="text-muted-foreground">{i.t('no_notes')}</p>
  // a running list reads in lowercase, as the terms were written
  const lower = (s: string) => s.toLocaleLowerCase(i.locale)
  const groups = ([[i.t('notes_flavors'), flavors], [i.t('notes_structure'), others]] as const).filter(([, list]) => list.length > 0)
  return (
    <div className={className}>
      <div className={cn('grid gap-x-[2em] gap-y-[1em]', columns === 2 && groups.length === 2 && 'grid-cols-2')}>
        {groups.map(([title, list]) => (
          <div key={title} className="min-w-0">
            <p className="mb-[0.5em] text-[0.62em] text-muted-foreground">{title}</p>
            <ul className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)_auto] items-center gap-x-[0.6em] gap-y-[0.42em] text-[0.8em]">
              {list.map((t) => <TallyRow key={t.key} term={t} />)}
            </ul>
          </div>
        ))}
      </div>
      {rest.length > 0 && (
        <p className="mt-[0.9em] text-[0.7em] text-muted-foreground">
          {i.t('also_named', { list: rest.map((t) => (t.cuppers > 1 ? `${lower(t.label)} (${t.cuppers})` : lower(t.label))).join(', ') })}
        </p>
      )}
      {quotes && <SameNotes notes={notes} />}
    </div>
  )
}

/** The notes more than one cupper wrote word for word, quoted: two at most. */
export function SameNotes({ notes, className }: { notes: ReportNote[]; className?: string }) {
  const i = useI18n()
  const same = useMemo(() => sameNotes(notes).slice(0, 2), [notes])
  if (!same.length) return null
  return (
    <div className={className}>
      {same.map((s) => (
        <p key={s.text} className="mt-[0.6em] text-[0.8em]">
          <span className="italic">“{s.text}”</span>
          <span className="ml-[0.5em] rounded-full bg-foreground/10 px-[0.5em] py-[0.05em] text-[0.8em] tabular-nums text-muted-foreground">
            {i.t('report_cuppers', { n: s.cuppers })}
          </span>
        </p>
      ))}
    </div>
  )
}
