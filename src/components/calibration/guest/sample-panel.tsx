'use client'

import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { SensoryWheelDialog } from '@/components/sensory/sensory-wheel-dialog'
import { ScoreSheet } from '@/components/cupping/score-sheet'
import { computeTotal, totalRange } from '@/lib/calibration/forms'
import { quarter } from '@/lib/calibration/stats'
import { isGraded, type Grading } from '@/lib/calibration/grading'
import { DESCRIPTOR_CAP, type CalibrationForm, type CalibrationSample, type CupLayout, type ScoreInput } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'
import { GradingChart } from '../attribute-charts'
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

/** A titled block of the sample. `centered` stacks the title over its aside, both centred, as over the cups. */
function Section({ title, children, aside, centered }: { title: string; children: React.ReactNode; aside?: React.ReactNode; centered?: boolean }) {
  return (
    <section className="py-2">
      <div className={cn('mb-3 flex gap-2', centered ? 'flex-col items-center gap-0.5 text-center' : 'items-baseline justify-between')}>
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
  return (
    <Section title={i.t('green_grading')}>
      <GradingChart grading={grading} className="text-[13px]" />
    </Section>
  )
}

export function SamplePanel({ sample, form, cups, layout, value, onChange, readOnly }: SamplePanelProps) {
  const i = useI18n()
  const [wheelOpen, setWheelOpen] = useState(false)
  const [sheet, setSheet] = useState<number | null>(null)
  const total = computeTotal(form, value.attributes)
  const setAttribute = (attribute: string, v: number | null) => onChange({ ...value, attributes: { ...value.attributes, [attribute]: v } })
  const range = totalRange(form)

  return (
    <div className="space-y-3">
      {!sample.hidden && <SampleInfo sample={sample} />}
      {sample.grading && <GradingInfo grading={sample.grading} />}

      <Section
        title={i.t('attributes')}
        aside={
          <span className="text-[13px] tabular-nums">
            <span className="text-muted-foreground">{i.t('total')} </span>
            <span className="text-[18px] font-semibold">{total === null ? '–' : i.num(quarter(total))}</span>
            <span className="text-muted-foreground"> / {i.num(range.max)}</span>
          </span>
        }
      >
        <div className="divide-y-[0.5px] divide-border">
          {form.attributes.map((a, k) => (
            <div key={a.attribute} className="py-2 first:pt-0 last:pb-0">
              <AttributeInput
                attribute={a}
                value={value.attributes[a.attribute] ?? null}
                disabled={readOnly}
                onChange={(v) => setAttribute(a.attribute, v)}
                onOpen={readOnly ? undefined : () => setSheet(k)}
              />
            </div>
          ))}
        </div>
        <ScoreSheet
          items={form.attributes.map((a) => ({ key: a.attribute, label: i.form(a.attribute), scale: a.scale, value: value.attributes[a.attribute] ?? null }))}
          index={readOnly ? null : sheet}
          onIndexChange={setSheet}
          onChange={setAttribute}
          format={(n) => i.num(n)}
          word={(w) => i.form(w)}
          text={{ done: i.t('done'), previous: i.t('previous_attribute'), next: i.t('next_attribute'), yes: i.t('yes'), no: i.t('no'), notScored: i.t('not_scored') }}
        />
      </Section>

      <Section centered title={i.t('cups')} aside={<span className="text-[12px] text-muted-foreground">{i.t('cups_hint')}</span>}>
        <CupGrid cups={cups} layout={layout} defects={form.defects} value={value.cup_defects} onChange={(cup_defects) => onChange({ ...value, cup_defects })} disabled={readOnly} />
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
