'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  SIEVES, defectTemplate, defectTemplateOptions, emptyGrading, greenAspectOptions, roastAspectOptions, type Grading,
} from '@/lib/calibration/grading'
import { MAX_SLEEVE_PHOTOS, applySleeveRead, type SleeveField, type SleeveMarks, type SleeveRead } from '@/lib/calibration/sleeve'
import type { CalibrationSample, LabelPhotoView, NewLabelPhoto } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { touchAutoFocus } from '../touch'
import { SHEET, SheetFooter, SheetHeader } from './sheet'
import { SleevePhotos } from './sleeve-photos'
import { VarietyPicker } from './variety-picker'
import { calculatePrimaryDefects, calculateSecondaryDefects } from '@/types/defect-configuration'

export type SampleText = Pick<
  CalibrationSample,
  'name' | 'farm' | 'producer' | 'origin' | 'region' | 'exporter' | 'reference' | 'variety' | 'process' | 'crop_year' | 'altitude' | 'screen' | 'quality' | 'notes'
>

type Field = { key: Exclude<keyof SampleText, 'variety' | 'notes'>; label: string; hint?: string; placeholder?: string; wide?: boolean }

/** In the order the dialog lays them out, two to a row; on a phone the `wide` ones take a row of their own. */
const FIELDS: Field[] = [
  { key: 'name', label: 'Lot name', placeholder: 'Cerrado NY2 17/18 fine cup', wide: true },
  { key: 'quality', label: 'Quality', placeholder: 'NY2 fine cup', wide: true },
  { key: 'farm', label: 'Farm', placeholder: 'Fazenda Santa Inês', wide: true },
  { key: 'producer', label: 'Producer', placeholder: 'Producer or cooperative', wide: true },
  { key: 'origin', label: 'Origin', placeholder: 'Brazil' },
  { key: 'region', label: 'Region', placeholder: 'Cerrado Mineiro' },
  { key: 'altitude', label: 'Altitude', hint: 'masl', placeholder: '1100–1250' },
  { key: 'process', label: 'Process', placeholder: 'Natural' },
  { key: 'crop_year', label: 'Crop', placeholder: '25/26' },
  { key: 'screen', label: 'Screen', placeholder: '17/18' },
  { key: 'exporter', label: 'Exporter', placeholder: 'Exporter name', wide: true },
  { key: 'reference', label: 'Reference', placeholder: "Exporter's or buyer's reference", wide: true },
]

export const emptySampleText = (): SampleText => ({
  name: '', farm: null, producer: null, origin: null, region: null, exporter: null, reference: null, variety: null, process: null,
  crop_year: null, altitude: null, screen: null, quality: null, notes: null,
})

/** A field the label filled: green when read cleanly, amber when it is worth a second look. */
const MARK: Record<'read' | 'unsure', string> = {
  read: 'border-emerald-500/60 bg-emerald-50/70 dark:bg-emerald-950/30',
  unsure: 'border-amber-500/80 bg-amber-50 dark:bg-amber-950/30',
}

/**
 * Add or edit a lot's details: what the guests see (unless blind) and what the
 * cards print. A photo of the sample sleeve fills in what its label says.
 * `addAnother` offers to save and start the next lot without closing.
 */
export function SampleDialog({
  open, onOpenChange, initial, title, onSubmit, addAnother = false, kept = [], onRemoveKept,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  initial: SampleText
  title: string
  onSubmit: (v: SampleText, photos: NewLabelPhoto[]) => Promise<void>
  addAnother?: boolean
  /** Label photos already kept on this lot. */
  kept?: LabelPhotoView[]
  onRemoveKept?: (photoId: string) => Promise<void>
}) {
  const [v, setV] = useState<SampleText>(initial)
  const [marks, setMarks] = useState<SleeveMarks>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [photos, setPhotos] = useState<NewLabelPhoto[]>([])
  // a fresh photo strip for every lot
  const [round, setRound] = useState(0)
  const current = useRef({ v, marks })
  current.current = { v, marks }

  const reset = (next: SampleText) => {
    setV(next)
    setMarks({})
    setError(null)
    setPhotos([])
    setRound((r) => r + 1)
  }
  useEffect(() => {
    if (open) {
      reset(initial)
      setSaved(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const set = (key: keyof SampleText, value: string | null) => {
    setV((x) => ({ ...x, [key]: value }))
    if (key in marks) {
      setMarks((m) => {
        const next = { ...m }
        delete next[key as SleeveField]
        return next
      })
    }
  }

  const fromLabel = (read: SleeveRead): number => {
    const r = applySleeveRead(current.current.v, current.current.marks, read)
    setV(r.form)
    setMarks(r.marks)
    return r.filled.length
  }

  const save = async (again: boolean) => {
    if (!v.name?.trim()) {
      setError('Give the lot a name.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit(v, photos)
      if (again) {
        setSaved(v.name.trim())
        reset(emptySampleText())
      } else {
        onOpenChange(false)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    void save(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* a little wider on a tablet; straight to the name with a mouse, no keyboard until asked with a finger */}
      <DialogContent className={cn('max-w-xl md:max-w-2xl', SHEET)} onOpenAutoFocus={touchAutoFocus('smp-name')}>
        <form onSubmit={submit} className="flex min-h-full flex-col gap-4">
          <SheetHeader
            title={title}
            description={saved
              ? <span className="font-medium text-emerald-700 dark:text-emerald-400">“{saved}” added. Ready for the next lot.</span>
              : <>Only the name is required.<span className="max-sm:hidden short:hidden"> In blind sessions none of this reaches the guests before the reveal.</span></>}
          />
          {kept.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {kept.map((k) => (
                <span key={k.id} className="relative h-14 w-14 overflow-hidden rounded-md border bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={k.url} alt="Label photo" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label="Remove kept photo"
                    className="absolute right-0 top-0 grid h-5 w-5 place-items-center coarse:h-7 coarse:w-7 rounded-bl bg-background/85 text-muted-foreground hover:text-foreground"
                    onClick={() => { setError(null); void onRemoveKept?.(k.id)?.catch((e) => setError(e instanceof Error ? e.message : 'Could not remove the photo')) }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <SleevePhotos key={round} onRead={fromLabel} onPhotos={setPhotos} max={Math.max(0, MAX_SLEEVE_PHOTOS - kept.length)} />
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:gap-y-3">
            {FIELDS.map((f) => (
              <div key={f.key} className={cn('space-y-1 sm:col-span-1 sm:space-y-1.5', f.wide && 'col-span-2')}>
                <Label htmlFor={`smp-${f.key}`}>
                  {f.label}
                  {f.hint && <span className="ml-1 font-normal text-muted-foreground">({f.hint})</span>}
                  {marks[f.key] === 'unsure' && <span className="ml-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">check</span>}
                </Label>
                <Input
                  id={`smp-${f.key}`}
                  value={v[f.key] ?? ''}
                  placeholder={f.placeholder}
                  className={cn(marks[f.key] && MARK[marks[f.key]!])}
                  onChange={(e) => set(f.key, e.target.value)}
                />
              </div>
            ))}
            <div className="col-span-2 space-y-1 sm:space-y-1.5">
              <Label htmlFor="smp-variety">
                Varieties
                {marks.variety === 'unsure' && <span className="ml-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">check</span>}
              </Label>
              <VarietyPicker id="smp-variety" value={v.variety} className={cn(marks.variety && MARK[marks.variety])} onChange={(variety) => set('variety', variety)} />
            </div>
            <div className="col-span-2 space-y-1 sm:space-y-1.5">
              <Label htmlFor="smp-notes">Notes for the guests</Label>
              <Textarea id="smp-notes" rows={2} value={v.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <SheetFooter>
            <Button type="button" variant="ghost" className="max-sm:hidden" onClick={() => onOpenChange(false)}>{saved ? 'Done' : 'Cancel'}</Button>
            {addAnother && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void save(true)}>Save and add next</Button>
            )}
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </SheetFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type NumKey = 'sample_weight_g' | 'moisture' | 'water_activity' | 'density' | 'quakers'
const NUMS: { key: NumKey; label: string; step: string; suffix?: string }[] = [
  { key: 'sample_weight_g', label: 'Sample weight', step: '1', suffix: 'g' },
  { key: 'moisture', label: 'Moisture', step: '0.1', suffix: '%' },
  { key: 'water_activity', label: 'Water activity', step: '0.01', suffix: 'aw' },
  { key: 'density', label: 'Density', step: '1', suffix: 'g/L' },
  { key: 'quakers', label: 'Quakers', step: '1' },
]

const NONE = '__none'

const toNum = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')))

/**
 * The green grading of a lot, the way the lab grades: weight, moisture, water
 * activity, density, aspects, screen distribution and defect counts. The
 * equivalents are worked out from the chosen defect template as you type.
 */
export function GradingDialog({
  open, onOpenChange, sampleName, quality, initial, onSubmit,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  sampleName: string
  quality?: string | null
  initial: Grading | null
  onSubmit: (g: Grading) => Promise<void>
}) {
  const [g, setG] = useState<Grading>(initial ?? emptyGrading())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setG(initial ?? emptyGrading())
      setError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const template = defectTemplate(g.defect_template)
  const defects = useMemo(() => [...template.configuration.defects].sort((a, b) => a.display_order - b.display_order), [template])
  const live = useMemo(() => {
    const has = Object.values(g.defects).some((n) => n > 0)
    if (!has) return null
    const p = calculatePrimaryDefects(template.configuration.defects, g.defects)
    const s = calculateSecondaryDefects(template.configuration.defects, g.defects)
    return { p, s, t: Math.round((p + s) * 100) / 100 }
  }, [g.defects, template])
  const screenSum = SIEVES.reduce((n, s) => n + (g.screens[s] ?? 0), 0)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSubmit(g)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('max-w-3xl', SHEET)} onOpenAutoFocus={touchAutoFocus()}>
        <div className="flex min-h-full flex-col gap-4">
          <SheetHeader
            title={
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Green grading · {sampleName}</span>
                {quality && <Badge variant="outline" className="font-normal">{quality}</Badge>}
              </span>
            }
            description="Guests see it when grading is shown, or at the reveal."
          />

          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {NUMS.map((f) => (
                <div key={f.key} className="flex flex-col justify-end gap-1.5">
                  <Label htmlFor={`g-${f.key}`} className="leading-snug">{f.label}{f.suffix && <span className="ml-1 text-muted-foreground">({f.suffix})</span>}</Label>
                  <Input id={`g-${f.key}`} inputMode="decimal" type="number" step={f.step} value={g[f.key] ?? ''} onChange={(e) => setG({ ...g, [f.key]: toNum(e.target.value) })} />
                </div>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Green aspect</Label>
                <Select value={g.green_aspect ?? NONE} onValueChange={(x) => setG({ ...g, green_aspect: x === NONE ? null : x })}>
                  <SelectTrigger><SelectValue placeholder="Not graded" /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Not graded</SelectItem>{greenAspectOptions().map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Roast aspect</Label>
                <Select value={g.roast_aspect ?? NONE} onValueChange={(x) => setG({ ...g, roast_aspect: x === NONE ? null : x })}>
                  <SelectTrigger><SelectValue placeholder="Not graded" /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Not graded</SelectItem>{roastAspectOptions().map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <Label>Screen distribution (%)</Label>
                <span className={`text-xs tabular-nums ${screenSum > 0 && Math.abs(screenSum - 100) > 0.5 ? 'text-amber-600' : 'text-muted-foreground'}`}>Sum {Math.round(screenSum * 10) / 10}%</span>
              </div>
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-9">
                {SIEVES.map((s) => (
                  <div key={s} className="space-y-1">
                    <span className="block text-center text-xs text-muted-foreground">{s === 'below' ? 'Below' : `#${s}`}</span>
                    <Input
                      inputMode="decimal" type="number" step="0.1" className="px-1 text-center"
                      value={g.screens[s] ?? ''}
                      onChange={(e) => {
                        const n = toNum(e.target.value)
                        const screens = { ...g.screens }
                        if (n === null || !Number.isFinite(n)) delete screens[s]
                        else screens[s] = n
                        setG({ ...g, screens })
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
                <div className="space-y-1.5 max-sm:w-full">
                  <Label>Defect template</Label>
                  <Select value={g.defect_template} onValueChange={(id) => setG({ ...g, defect_template: id, defects: {} })}>
                    <SelectTrigger className="w-full sm:w-[280px]"><SelectValue /></SelectTrigger>
                    <SelectContent>{defectTemplateOptions().map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <p className="text-sm tabular-nums">
                  Primary <b>{live?.p ?? '–'}</b> · Secondary <b>{live?.s ?? '–'}</b> · Total <b>{live?.t ?? '–'}</b>
                </p>
              </div>
              <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {defects.map((d) => (
                  <label key={d.name} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm" title={d.description}>
                      {d.name}
                      <span className="ml-1 text-[11px] text-muted-foreground">{d.category === 'primary' ? 'P' : 'S'} ×{d.weight}</span>
                    </span>
                    <Input
                      inputMode="numeric" type="number" min={0} step="1" className="h-8 w-20 text-right"
                      value={g.defects[d.name] ?? ''}
                      onChange={(e) => {
                        const n = toNum(e.target.value)
                        const next = { ...g.defects }
                        if (n === null || !Number.isFinite(n) || n <= 0) delete next[d.name]
                        else next[d.name] = Math.round(n)
                        setG({ ...g, defects: next })
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="g-notes">Grading notes</Label>
              <Textarea id="g-notes" rows={2} value={g.notes ?? ''} onChange={(e) => setG({ ...g, notes: e.target.value || null })} />
            </div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
          <SheetFooter>
            <Button type="button" variant="ghost" className="max-sm:hidden" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="button" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Save grading'}</Button>
          </SheetFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
