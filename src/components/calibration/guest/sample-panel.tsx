'use client'

import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { SensoryWheelDialog } from '@/components/sensory/sensory-wheel-dialog'
import { computeTotal, totalRange } from '@/lib/calibration/forms'
import { isGraded, SIEVES, type Grading } from '@/lib/calibration/grading'
import { DESCRIPTOR_CAP, type CalibrationForm, type CalibrationSample, type CupLayout, type ScoreInput } from '@/lib/calibration/types'
import { useI18n } from '../i18n-context'
import { AttributeInput } from './attribute-input'
import { CupGrid } from './cup-grid'

export interface GuestSample extends CalibrationSample {
  hidden: boolean
}

export interface SamplePanelProps {
  sample: GuestSample
  form: CalibrationForm
  cups: number
  layout: CupLayout
  value: ScoreInput
  onChange: (next: ScoreInput) => void
  readOnly: boolean
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="rounded-[20px] border-[0.5px] border-border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function SampleInfo({ sample }: { sample: GuestSample }) {
  const i = useI18n()
  const rows: [string, string | null][] = [
    [i.t('origin'), [sample.origin, sample.region].filter(Boolean).join(' · ') || null],
    [i.t('exporter'), sample.exporter],
    [i.t('reference'), sample.reference],
    [i.t('variety'), sample.variety],
    [i.t('process'), sample.process],
    [i.t('crop'), sample.crop_year],
    [i.t('screen'), sample.screen],
    [i.t('quality'), sample.quality],
  ]
  const shown = rows.filter(([, v]) => v)
  if (!shown.length && !sample.notes) return null
  return (
    <Section title={i.t('sample_info')}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
        {shown.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[11px] text-muted-foreground">{k}</dt>
            <dd className="truncate font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {sample.notes && <p className="mt-3 text-[13px] text-muted-foreground">{sample.notes}</p>}
    </Section>
  )
}

export function GradingInfo({ grading }: { grading: Grading }) {
  const i = useI18n()
  if (!isGraded(grading)) return null
  const facts: [string, string][] = []
  if (grading.moisture !== null) facts.push([i.t('moisture'), `${i.num(grading.moisture, 1)}%`])
  if (grading.water_activity !== null) facts.push([i.t('water_activity'), i.num(grading.water_activity, 3)])
  if (grading.density !== null) facts.push([i.t('density'), `${i.num(grading.density, 0)} g/L`])
  if (grading.total !== null) facts.push([i.t('defects_equiv'), `${i.num(grading.total, 1)} (${i.t('primary')} ${i.num(grading.primary, 1)} · ${i.t('secondary')} ${i.num(grading.secondary, 1)})`])
  if (grading.quakers !== null) facts.push([i.t('quakers'), i.num(grading.quakers, 0)])
  if (grading.green_aspect) facts.push([i.t('green_aspect'), grading.green_aspect])
  if (grading.roast_aspect) facts.push([i.t('roast_aspect'), grading.roast_aspect])
  const screens = SIEVES.filter((s) => (grading.screens[s] ?? 0) > 0)
  const max = Math.max(1, ...screens.map((s) => grading.screens[s]))
  return (
    <Section title={i.t('green_grading')}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
        {facts.map(([k, v]) => (
          <div key={k} className={k === i.t('defects_equiv') ? 'col-span-2' : ''}>
            <dt className="text-[11px] text-muted-foreground">{k}</dt>
            <dd className="font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {screens.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-[11px] text-muted-foreground">{i.t('screen_distribution')}</p>
          <div className="space-y-1">
            {screens.map((s) => (
              <div key={s} className="flex items-center gap-2 text-[12px] tabular-nums">
                <span className="w-12 shrink-0 text-muted-foreground">{s === 'below' ? i.t('below') : s}</span>
                <span className="h-2.5 rounded-r-[4px] bg-[#556b2f]" style={{ width: `${(grading.screens[s] / max) * 70}%` }} />
                <span>{i.num(grading.screens[s], 1)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {grading.notes && <p className="mt-3 text-[13px] text-muted-foreground">{grading.notes}</p>}
    </Section>
  )
}

export function SamplePanel({ sample, form, cups, layout, value, onChange, readOnly }: SamplePanelProps) {
  const i = useI18n()
  const [wheelOpen, setWheelOpen] = useState(false)
  const total = computeTotal(form, value.attributes)
  const range = totalRange(form)

  return (
    <div className="space-y-3">
      {!sample.hidden && <SampleInfo sample={sample} />}
      {sample.grading && <GradingInfo grading={sample.grading} />}

      <Section title={i.t('cups')} aside={<span className="text-[12px] text-muted-foreground">{i.t('cups_hint')}</span>}>
        <CupGrid cups={cups} layout={layout} defects={form.defects} value={value.cup_defects} onChange={(cup_defects) => onChange({ ...value, cup_defects })} disabled={readOnly} />
      </Section>

      <Section
        title={i.t('attributes')}
        aside={
          <span className="text-[13px] tabular-nums">
            <span className="text-muted-foreground">{i.t('total')} </span>
            <span className="text-[18px] font-semibold">{total === null ? '–' : i.num(total)}</span>
            <span className="text-muted-foreground"> / {i.num(range.max)}</span>
          </span>
        }
      >
        <div className="space-y-5">
          {form.attributes.map((a) => (
            <AttributeInput
              key={a.attribute}
              attribute={a}
              value={value.attributes[a.attribute] ?? null}
              disabled={readOnly}
              onChange={(v) => onChange({ ...value, attributes: { ...value.attributes, [a.attribute]: v } })}
            />
          ))}
        </div>
      </Section>

      <Section title={i.t('aromas_flavors')} aside={<span className="text-[12px] text-muted-foreground">{i.t('picks_of', { n: value.descriptors.length, cap: DESCRIPTOR_CAP })}</span>}>
        {value.descriptors.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {value.descriptors.map((p) => (
              <span key={p.join('>')} className="rounded-full bg-muted px-3 py-1 text-[13px]">{i.leaf(p)}</span>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setWheelOpen(true)}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-full border-[0.5px] border-border bg-background text-[14px] font-medium"
        >
          <Sparkles className="h-4 w-4 text-[#556b2f]" />
          {value.descriptors.length ? i.t('open_wheel') : i.t('add_descriptors')}
        </button>
        <SensoryWheelDialog
          open={wheelOpen}
          onOpenChange={setWheelOpen}
          title={i.t('aromas_flavors')}
          value={value.descriptors}
          cap={DESCRIPTOR_CAP}
          readOnly={readOnly}
          labels={i.wheelLabels}
          chipLabel={i.leaf}
          showStick={false}
          strings={{
            count: (n, cap) => i.t('picks_of', { n, cap }),
            cancel: i.t('cancel'),
            close: i.t('done'),
            save: i.t('save'),
            remove: (term) => `${i.t('remove')} ${term}`,
            wholeWheel: i.t('whole_wheel'),
            zoomOut: (family) => (family ? i.t('zoom_out_of', { family: i.wheel(family) }) : i.t('whole_wheel')),
            description: i.t('add_descriptors'),
          }}
          onSave={(descriptors) => onChange({ ...value, descriptors })}
        />
      </Section>

      <Section title={i.t('notes')}>
        <textarea
          value={value.notes ?? ''}
          disabled={readOnly}
          onChange={(e) => onChange({ ...value, notes: e.target.value })}
          placeholder={i.t('notes_placeholder')}
          rows={3}
          maxLength={2000}
          className="w-full resize-y rounded-[12px] border-[0.5px] border-border bg-background p-3 text-[16px] outline-none focus:ring-2 focus:ring-[#556b2f]/40"
        />
      </Section>
    </div>
  )
}
