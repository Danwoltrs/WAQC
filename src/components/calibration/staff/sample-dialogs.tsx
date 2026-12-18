'use client'

import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  SIEVES, defectTemplate, defectTemplateOptions, emptyGrading, greenAspectOptions, roastAspectOptions, type Grading,
} from '@/lib/calibration/grading'
import type { CalibrationSample } from '@/lib/calibration/types'
import { VarietyPicker } from './variety-picker'
import { calculatePrimaryDefects, calculateSecondaryDefects } from '@/types/defect-configuration'

export type SampleText = Pick<
  CalibrationSample,
  'name' | 'farm' | 'producer' | 'origin' | 'region' | 'exporter' | 'reference' | 'variety' | 'process' | 'crop_year' | 'altitude' | 'screen' | 'quality' | 'notes'
>

type Field = { key: Exclude<keyof SampleText, 'variety' | 'notes'>; label: string; hint?: string; placeholder?: string }

/** In the order the dialog lays them out, two to a row. */
const FIELDS: Field[] = [
  { key: 'name', label: 'Lot name', placeholder: 'Cerrado NY2 17/18 fine cup' },
  { key: 'quality', label: 'Quality', placeholder: 'NY2 fine cup' },
  { key: 'farm', label: 'Farm', placeholder: 'Fazenda Santa Inês' },
  { key: 'producer', label: 'Producer', placeholder: 'Producer or cooperative' },
  { key: 'origin', label: 'Origin', placeholder: 'Brazil' },
  { key: 'region', label: 'Region', placeholder: 'Cerrado Mineiro' },
  { key: 'altitude', label: 'Altitude', hint: 'masl', placeholder: '1100–1250' },
  { key: 'process', label: 'Process', placeholder: 'Natural' },
  { key: 'crop_year', label: 'Crop', placeholder: '25/26' },
  { key: 'screen', label: 'Screen', placeholder: '17/18' },
  { key: 'exporter', label: 'Exporter', placeholder: 'Exporter name' },
  { key: 'reference', label: 'Reference', placeholder: "Exporter's or buyer's reference" },
]

export const emptySampleText = (): SampleText => ({
  name: '', farm: null, producer: null, origin: null, region: null, exporter: null, reference: null, variety: null, process: null,
  crop_year: null, altitude: null, screen: null, quality: null, notes: null,
})

/** Add or edit a lot's details: what the guests see (unless blind) and what the cards print. */
export function SampleDialog({
  open, onOpenChange, initial, title, onSubmit,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  initial: SampleText
  title: string
  onSubmit: (v: SampleText) => Promise<void>
}) {
  const [v, setV] = useState<SampleText>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setV(initial)
      setError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!v.name?.trim()) {
      setError('Give the lot a name.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit(v)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Only the name is required. In blind sessions none of this reaches the guests before the reveal.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.key} className="space-y-1.5">
                <Label htmlFor={`smp-${f.key}`}>
                  {f.label}
                  {f.hint && <span className="ml-1 font-normal text-muted-foreground">({f.hint})</span>}
                </Label>
                <Input id={`smp-${f.key}`} value={v[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
              </div>
            ))}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="smp-variety">Varieties</Label>
              <VarietyPicker id="smp-variety" value={v.variety} onChange={(variety) => setV({ ...v, variety })} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="smp-notes">Notes for the guests</Label>
              <Textarea id="smp-notes" rows={2} value={v.notes ?? ''} onChange={(e) => setV({ ...v, notes: e.target.value })} />
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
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
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-x-2 gap-y-1 pr-6">
            <span>Green grading · {sampleName}</span>
            {quality && <Badge variant="outline" className="font-normal">{quality}</Badge>}
          </DialogTitle>
          <DialogDescription>Guests see it when grading is shown, or at the reveal.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-5">
            {NUMS.map((f) => (
              <div key={f.key} className="space-y-1.5">
                <Label htmlFor={`g-${f.key}`}>{f.label}{f.suffix && <span className="ml-1 text-muted-foreground">({f.suffix})</span>}</Label>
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
              <div className="space-y-1.5">
                <Label>Defect template</Label>
                <Select value={g.defect_template} onValueChange={(id) => setG({ ...g, defect_template: id, defects: {} })}>
                  <SelectTrigger className="w-[280px]"><SelectValue /></SelectTrigger>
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
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Save grading'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
