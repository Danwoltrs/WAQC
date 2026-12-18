'use client'

import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { LOCALES, LOCALE_NAMES, type Locale } from '@/lib/calibration/i18n'
import { cupRows } from '@/lib/calibration/cups'
import { CUP_LAYOUTS, MAX_CUPS, type CalibrationSession, type CompanyRole, type CupLayout, type FormChanges, type SessionCompany } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { staffApi, type CompanyDraft, type FormChoice } from './api'
import { NO_CHANGES, ScaleSetting, carryChanges, changesProblem, changesToSend } from './scale-setting'

export const CUP_LAYOUT_LABEL: Record<CupLayout, string> = {
  row: 'Sideways',
  two_rows: 'Two rows',
  pyramid: 'Pyramid',
  column: 'Upright',
  triangle: 'Triangle',
}

export const ROLE_LABEL: Record<CompanyRole, string> = {
  buyer: 'Buyer',
  roaster: 'Roaster',
  importer: 'Importer',
  exporter: 'Exporter',
  producer: 'Producer',
  other: 'Other',
}

export interface SessionFormValue {
  title: string
  session_date: string
  location: string
  companies: CompanyDraft[]
  cups_per_sample: number
  cup_layout: CupLayout
  form: { source: FormChoice['source']; source_id: string } & FormChanges
  blind: boolean
  show_grading: boolean
  share_results: boolean
  default_locale: Locale
  notes: string
}

export function emptySessionForm(): SessionFormValue {
  return {
    title: '',
    session_date: new Date().toISOString().slice(0, 10),
    location: '',
    companies: [],
    cups_per_sample: 5,
    cup_layout: 'row',
    form: { source: 'builtin', source_id: 'sca-standard', ...NO_CHANGES },
    blind: false,
    show_grading: true,
    share_results: false,
    default_locale: 'en',
    notes: '',
  }
}

export function sessionFormFrom(s: CalibrationSession, companies: SessionCompany[]): SessionFormValue {
  return {
    title: s.title,
    session_date: s.session_date,
    location: s.location ?? '',
    companies: companies.map((c) => ({ company_id: c.company_id, name: c.name, role: c.role })),
    cups_per_sample: s.cups_per_sample,
    cup_layout: s.cup_layout,
    form: { source: s.form.source, source_id: s.form.source_id, scales: s.form.scales ?? [], removed: s.form.removed ?? [], added: s.form.added ?? [] },
    blind: s.blind,
    show_grading: s.show_grading,
    share_results: s.share_results,
    default_locale: s.default_locale,
    notes: s.notes ?? '',
  }
}

/**
 * Cups per lot, typed or stepped with − and +, kept between `min` and
 * MAX_CUPS. A number in range applies as it is typed, so the layouts follow;
 * anything else settles to the nearest allowed when the field is left.
 */
function CupCount({ id, value, min, onChange }: { id: string; value: number; min: number; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const typed = draft === null ? null : parseInt(draft, 10)
  const outside = typed !== null && (!Number.isFinite(typed) || typed < min || typed > MAX_CUPS)
  const settle = () => {
    if (typed !== null && Number.isFinite(typed)) onChange(Math.min(MAX_CUPS, Math.max(min, typed)))
    setDraft(null)
  }
  const step = (n: number) => {
    setDraft(null)
    onChange(Math.min(MAX_CUPS, Math.max(min, n)))
  }
  return (
    <div>
      <div className="flex h-10 items-center gap-1">
        <Button type="button" variant="outline" size="icon" disabled={value <= min} onClick={() => step(value - 1)} aria-label="Fewer cups">
          <Minus className="h-4 w-4" />
        </Button>
        <Input
          id={id}
          value={draft ?? String(value)}
          inputMode="numeric"
          autoComplete="off"
          aria-invalid={outside || undefined}
          className="h-10 w-12 px-1 text-center text-lg font-semibold tabular-nums"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const raw = e.target.value.replace(/\D/g, '').slice(0, 2)
            setDraft(raw)
            const n = parseInt(raw, 10)
            if (n >= min && n <= MAX_CUPS) onChange(n)
          }}
          onBlur={settle}
          onKeyDown={(e) => {
            // Enter settles the number instead of sending the form; arrows step.
            if (e.key === 'Enter') { e.preventDefault(); settle(); e.currentTarget.select() }
            else if (e.key === 'ArrowUp') { e.preventDefault(); step(value + 1) }
            else if (e.key === 'ArrowDown') { e.preventDefault(); step(value - 1) }
          }}
        />
        <Button type="button" variant="outline" size="icon" disabled={value >= MAX_CUPS} onClick={() => step(value + 1)} aria-label="More cups">
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {outside && <p className="mt-1 text-xs text-destructive">{min === MAX_CUPS ? `${MAX_CUPS} cups` : `${min} to ${MAX_CUPS} cups`}</p>}
    </div>
  )
}

/** A thumbnail of the cups in one layout, at the session's cup count. */
function LayoutPreview({ cups, layout }: { cups: number; layout: CupLayout }) {
  const rows = cupRows(cups, layout)
  const widest = Math.max(...rows.map((r) => r.length))
  const tall = rows.length
  // Fit an 80 x 56 box; a 12-cup column or row gets smaller dots.
  const dot = Math.max(4, Math.min(12, Math.floor(Math.min(80 / widest, 56 / tall)) - 2))
  return (
    <div className="flex h-14 w-20 flex-col items-center justify-center gap-0.5" aria-hidden>
      {rows.map((row) => (
        <div key={row[0]} className="flex gap-0.5">
          {row.map((c) => <span key={c} className="rounded-full border border-foreground/60" style={{ width: dot, height: dot }} />)}
        </div>
      ))}
    </div>
  )
}

/** Companies at the table: search the register, or type a name that is not in it. */
function CompanyPicker({ value, onChange }: { value: CompanyDraft[]; onChange: (v: CompanyDraft[]) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ id: string; name: string; legal_name: string }[]>([])
  const seq = useRef(0)

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setHits([])
      return
    }
    const n = ++seq.current
    const t = setTimeout(async () => {
      try {
        const res = await staffApi<{ companies: { id: string; name: string; legal_name: string }[] }>(`/api/calibration/companies?q=${encodeURIComponent(term)}`)
        if (n === seq.current) setHits(res.companies)
      } catch {
        if (n === seq.current) setHits([])
      }
    }, 250)
    return () => clearTimeout(t)
  }, [q])

  const add = (c: CompanyDraft) => {
    if (!c.name.trim() || value.some((v) => v.name.toLowerCase() === c.name.trim().toLowerCase())) return
    onChange([...value, { ...c, name: c.name.trim() }])
    setQ('')
    setHits([])
  }

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((c, idx) => (
            <li key={c.name} className="flex items-center gap-2 rounded-md border bg-card px-2 py-1.5">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
              {c.company_id && <span className="text-[11px] text-muted-foreground">in register</span>}
              <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remove ${c.name}`} onClick={() => onChange(value.filter((_, k) => k !== idx))}>
                <X className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative flex gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add({ company_id: null, name: q, role: 'other' })
            }
          }}
          placeholder="Search a company or type a name (Dunkin', Ahold, an exporter…)"
        />
        <Button type="button" variant="outline" onClick={() => add({ company_id: null, name: q, role: 'other' })} disabled={!q.trim()}>
          Add
        </Button>
        {hits.length > 0 && (
          <ul className="absolute left-0 right-[230px] top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-md border bg-popover p-1 shadow-md">
            {hits.map((h) => (
              <li key={h.id}>
                <button type="button" className="w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent" onClick={() => add({ company_id: h.id, name: h.name, role: 'other' })}>
                  <span className="font-medium">{h.name}</span>
                  {h.legal_name !== h.name && <span className="ml-1.5 text-xs text-muted-foreground">{h.legal_name}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Guests pick their company from this list when they join. A company a guest types is added for the next person.</p>
    </div>
  )
}

export interface SessionFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: SessionFormValue
  mode: 'create' | 'edit'
  /** Once anyone has scored the form is fixed and cups can only be added. */
  lockScoring?: boolean
  onSubmit: (v: SessionFormValue) => Promise<void>
}

export function SessionFormDialog({ open, onOpenChange, initial, mode, lockScoring, onSubmit }: SessionFormDialogProps) {
  const [v, setV] = useState<SessionFormValue>(initial)
  const [forms, setForms] = useState<FormChoice[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setV(initial)
      setError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open || forms.length) return
    staffApi<{ forms: FormChoice[] }>('/api/calibration/forms')
      .then((r) => setForms(r.forms))
      .catch(() => setForms([]))
  }, [open, forms.length])

  const set = <K extends keyof SessionFormValue>(k: K, val: SessionFormValue[K]) => setV((cur) => ({ ...cur, [k]: val }))
  const formKey = `${v.form.source}:${v.form.source_id}`
  const chosen = forms.find((f) => `${f.source}:${f.source_id}` === formKey)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!v.title.trim()) {
      setError('Give the session a title.')
      return
    }
    const problem = changesProblem(v.form, chosen?.attributes)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({ ...v, form: { source: v.form.source, source_id: v.form.source_id, ...changesToSend(v.form, chosen?.attributes) } })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  const heading = 'text-xs font-semibold uppercase tracking-wide text-muted-foreground'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fixed inset-0 left-0 top-0 flex h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:p-0">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="border-b px-6 py-4 pr-14">
            <DialogTitle>{mode === 'create' ? 'New calibration session' : 'Session settings'}</DialogTitle>
            <DialogDescription>
              {mode === 'create'
                ? 'Set the table up: who is cupping, how many cups, which form and scale. Lots are added next.'
                : 'Changes reach the guests on their next refresh.'}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto grid max-w-7xl gap-x-12 gap-y-8 px-6 py-6 lg:grid-cols-2">
              {/* left: who, where, and how the session behaves */}
              <section className="space-y-5">
                <h3 className={heading}>Session</h3>
                <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
                  <div className="space-y-1.5">
                    <Label htmlFor="cal-title">Title</Label>
                    <Input id="cal-title" value={v.title} onChange={(e) => set('title', e.target.value)} placeholder="Dunkin' x Wolthers calibration, Santos" maxLength={160} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cal-date">Date</Label>
                    <Input id="cal-date" type="date" value={v.session_date} onChange={(e) => set('session_date', e.target.value)} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cal-location">Location</Label>
                  <Input id="cal-location" value={v.location} onChange={(e) => set('location', e.target.value)} placeholder="Santos lab" maxLength={160} />
                </div>

                <div className="space-y-1.5">
                  <Label>Companies at the table</Label>
                  <CompanyPicker value={v.companies} onChange={(c) => set('companies', c)} />
                </div>

                <div className="space-y-3 rounded-lg border p-3">
                  <label className="flex items-start justify-between gap-4">
                    <span>
                      <span className="block text-sm font-medium">Blind</span>
                      <span className="block text-xs text-muted-foreground">Guests see sample numbers only. Lot details and grading show once you reveal the results. Print blind cards with the QR and number only.</span>
                    </span>
                    <Switch checked={v.blind} onCheckedChange={(b) => set('blind', b)} />
                  </label>
                  <label className="flex items-start justify-between gap-4">
                    <span>
                      <span className="block text-sm font-medium">Show grading while cupping</span>
                      <span className="block text-xs text-muted-foreground">Guests see the green grading (moisture, screen, defects) on each lot. Ignored in blind mode until the reveal.</span>
                    </span>
                    <Switch checked={v.show_grading} onCheckedChange={(b) => set('show_grading', b)} />
                  </label>
                  <label className="flex items-start justify-between gap-4">
                    <span>
                      <span className="block text-sm font-medium">Share results with everyone</span>
                      <span className="block text-xs text-muted-foreground">Only when the whole table agrees. On: guests see every cupper by name, attribute by attribute, on their phone and in their PDF. Off: a personal calibration, where each guest sees their own scores against the table and the Wolthers reference.</span>
                    </span>
                    <Switch checked={v.share_results} onCheckedChange={(b) => set('share_results', b)} />
                  </label>
                  <div className="flex items-center justify-between gap-4">
                    <span>
                      <span className="block text-sm font-medium">Default language</span>
                      <span className="block text-xs text-muted-foreground">Phones open in this language; guests can switch at any time.</span>
                    </span>
                    <Select value={v.default_locale} onValueChange={(l) => set('default_locale', l as Locale)}>
                      <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {LOCALES.map((l) => <SelectItem key={l} value={l}>{LOCALE_NAMES[l]}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cal-notes">Internal notes</Label>
                  <Textarea id="cal-notes" value={v.notes} onChange={(e) => set('notes', e.target.value)} rows={2} placeholder="Only Wolthers staff see these." maxLength={2000} />
                </div>
              </section>

              {/* right: the cups, the form and its scale */}
              <section className="space-y-5">
                <h3 className={heading}>Cupping</h3>
                <div className="grid gap-4 sm:grid-cols-[170px_1fr]">
                  <div className="space-y-1.5">
                    <Label htmlFor="cal-cups">Cups per sample</Label>
                    <CupCount id="cal-cups" value={v.cups_per_sample} min={lockScoring ? initial.cups_per_sample : 1} onChange={(n) => set('cups_per_sample', n)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Cupping form</Label>
                    <Select
                      value={formKey}
                      disabled={lockScoring}
                      onValueChange={(key) => {
                        const f = forms.find((x) => `${x.source}:${x.source_id}` === key)
                        if (!f) return
                        set('form', {
                          source: f.source,
                          source_id: f.source_id,
                          // A new form brings new attributes: what was set for the whole form moves over.
                          ...carryChanges(v.form, chosen?.attributes, f.attributes),
                        })
                      }}
                    >
                      <SelectTrigger><SelectValue placeholder={forms.length ? 'Choose a form' : 'Loading forms…'} /></SelectTrigger>
                      <SelectContent>
                        {forms.filter((f) => f.source === 'builtin').map((f) => (
                          <SelectItem key={`${f.source}:${f.source_id}`} value={`${f.source}:${f.source_id}`}>{f.name}</SelectItem>
                        ))}
                        {forms.some((f) => f.source === 'quality_template') && (
                          <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Quality templates</div>
                        )}
                        {forms.filter((f) => f.source === 'quality_template').map((f) => (
                          <SelectItem key={`${f.source}:${f.source_id}`} value={`${f.source}:${f.source_id}`}>{f.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {chosen && chosen.defects.length > 0 && (
                      <p className="text-xs text-muted-foreground">Cup defects: {chosen.defects.join(', ')}</p>
                    )}
                    {lockScoring && <p className="text-xs text-muted-foreground">Cuppers have already scored: the form and its scale are locked, and cups can only be added.</p>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label id="cal-cup-layout">How the cups stand on the table</Label>
                  <div role="radiogroup" aria-labelledby="cal-cup-layout" className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-3 xl:grid-cols-5">
                    {CUP_LAYOUTS.map((layout) => (
                      <button
                        key={layout}
                        type="button"
                        role="radio"
                        aria-checked={v.cup_layout === layout}
                        onClick={() => set('cup_layout', layout)}
                        className={cn(
                          'flex flex-col items-center gap-2 rounded-lg border p-2.5 text-sm transition-colors',
                          v.cup_layout === layout ? 'border-foreground bg-muted font-medium' : 'hover:bg-muted/50',
                        )}
                      >
                        <LayoutPreview cups={v.cups_per_sample} layout={layout} />
                        {CUP_LAYOUT_LABEL[layout]}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">Phones show the cups in this arrangement, numbered left to right, top to bottom. You can change it at any time.</p>
                </div>

                <div className="space-y-1.5">
                  <Label>Attributes and scales</Label>
                  <p className="text-xs text-muted-foreground">Each attribute starts on the form&apos;s scale. Pick a ready-made one for the whole form, or open an attribute to set its own numbers and step, or words. Leave attributes out or add your own.</p>
                  <ScaleSetting
                    attributes={chosen ? chosen.attributes : null}
                    value={v.form}
                    onChange={(changes) => set('form', { ...v.form, ...changes })}
                    disabled={lockScoring}
                  />
                </div>
              </section>
            </div>
          </div>

          <DialogFooter className="static m-0 rounded-none px-6 sm:m-0 sm:px-6">
            {error && <p className="mr-auto text-sm text-destructive">{error}</p>}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : mode === 'create' ? 'Create session' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
