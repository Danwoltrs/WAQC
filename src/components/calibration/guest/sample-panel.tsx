'use client'

import { useState } from 'react'
import { SensoryWheelDialog } from '@/components/sensory/sensory-wheel-dialog'
import { ScoreSheet } from '@/components/cupping/score-sheet'
import { computeTotal, totalRange } from '@/lib/calibration/forms'
import { quarter } from '@/lib/calibration/stats'
import { isGraded, type Grading } from '@/lib/calibration/grading'
import { farmBesideName, formatAltitude } from '@/lib/calibration/lot-facts'
import { DESCRIPTOR_CAP, type CalibrationForm, type CalibrationSample, type CupLayout, type ScoreInput } from '@/lib/calibration/types'
import { cn } from '@/lib/utils'
import { useI18n } from '../i18n-context'
import { GradingChart, ScoreRadar } from '../attribute-charts'
import { AttributeInput, AttributeRow } from './attribute-input'
import { CupDots, CupGrid, type AddedDefect } from './cup-grid'
import { CupDrawer } from './cup-drawer'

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
  /** A desktop screen: the lab's table layout instead of the phone's. */
  wide?: boolean
  /** Defects this cupper added (not on the form), offered on every lot. */
  addedDefects?: AddedDefect[]
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="py-2">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function SampleInfo({ sample, inline }: { sample: GuestSample; inline?: boolean }) {
  const i = useI18n()
  const rows: [string, string | null][] = [
    [i.t('farm'), farmBesideName(sample)],
    [i.t('producer'), sample.producer],
    [i.t('origin'), [sample.origin, sample.region].filter(Boolean).join(' · ') || null],
    [i.t('altitude'), formatAltitude(i.locale, sample.altitude)],
    [i.t('variety'), sample.variety],
    [i.t('process'), sample.process],
    [i.t('crop'), sample.crop_year],
    [i.t('screen'), sample.screen],
    [i.t('exporter'), sample.exporter],
    [i.t('reference'), sample.reference],
    [i.t('quality'), sample.quality],
  ]
  const shown = rows.filter(([, v]) => v)
  if (!shown.length && !sample.notes) return null
  // The wide screen: one line under the name, as on the lab's cupping screen
  if (inline) {
    return (
      <section className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5 text-[13px]">
        {shown.map(([k, v]) => (
          <span key={k} className="flex min-w-0 items-baseline gap-1.5">
            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{k}</span>
            <span className="font-medium">{v}</span>
          </span>
        ))}
        {sample.notes && <p className="basis-full text-muted-foreground">{sample.notes}</p>}
      </section>
    )
  }
  // The lot's description, straight under its name at the top of the page
  return (
    <section className="pb-2">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
        {shown.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[11px] text-muted-foreground">{k}</dt>
            <dd className="truncate font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {sample.notes && <p className="mt-3 text-[13px] text-muted-foreground">{sample.notes}</p>}
    </section>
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

export function SamplePanel({ sample, form, cups, layout, value, onChange, readOnly, wide, addedDefects }: SamplePanelProps) {
  const i = useI18n()
  const [wheelOpen, setWheelOpen] = useState(false)
  const [sheet, setSheet] = useState<number | null>(null)
  const total = computeTotal(form, value.attributes)
  const setAttribute = (attribute: string, v: number | null) => onChange({ ...value, attributes: { ...value.attributes, [attribute]: v } })
  const range = totalRange(form)

  const totalLine = (
    <span className="text-[13px] tabular-nums">
      <span className="text-muted-foreground">{i.t('total')} </span>
      <span className="text-[18px] font-semibold">{total === null ? '–' : i.num(quarter(total))}</span>
      <span className="text-muted-foreground"> / {i.num(range.max)}</span>
    </span>
  )

  const scoreSheet = (
    <ScoreSheet
      items={form.attributes.map((a) => ({ key: a.attribute, label: i.form(a.attribute), hint: i.formEn(a.attribute), scale: a.scale, value: value.attributes[a.attribute] ?? null }))}
      index={readOnly ? null : sheet}
      onIndexChange={setSheet}
      onChange={setAttribute}
      format={(n) => i.num(n)}
      word={(w) => i.form(w)}
      text={{ done: i.t('done'), previous: i.t('previous_attribute'), next: i.t('next_attribute'), yes: i.t('yes'), no: i.t('no'), notScored: i.t('not_scored') }}
    />
  )

  const cupGrid = (
    <CupGrid cups={cups} layout={layout} defects={form.defects} added={addedDefects} value={value.cup_defects} onChange={(cup_defects) => onChange({ ...value, cup_defects })} disabled={readOnly} />
  )

  const wheel = (
    <>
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
        className="relative flex h-12 w-full items-center justify-center rounded-full border-[0.5px] border-border bg-background text-[14px] font-medium hover:bg-muted/50"
      >
        {wide ? i.t('add_descriptors') : i.t('aromas_flavors')}
        <span className="absolute right-5 text-[12px] font-normal tabular-nums text-muted-foreground">{i.t('picks_of', { n: value.descriptors.length, cap: DESCRIPTOR_CAP })}</span>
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
    </>
  )

  const box = 'w-full resize-y rounded-[12px] border-[0.5px] border-border bg-background p-3 text-[16px] outline-none focus:ring-2 focus:ring-[#556b2f]/40 lg:text-[14px]'
  // Your note on the hot cup, then, apart, how it changed as it cooled.
  const notes = (
    <div className="space-y-3">
      <textarea
        value={value.notes ?? ''}
        disabled={readOnly}
        onChange={(e) => onChange({ ...value, notes: e.target.value })}
        placeholder={i.t('notes_placeholder')}
        rows={3}
        maxLength={2000}
        aria-label={i.t('notes')}
        className={box}
      />
      <label className="block space-y-1.5">
        <span className="block text-[12px] font-medium text-muted-foreground">{i.t('cooled')}</span>
        <textarea
          value={value.cooled_notes ?? ''}
          disabled={readOnly}
          onChange={(e) => onChange({ ...value, cooled_notes: e.target.value })}
          placeholder={i.t('cooled_placeholder')}
          rows={2}
          maxLength={2000}
          className={box}
        />
      </label>
    </div>
  )

  if (wide) {
    const wordColumn = form.attributes.some((a) => a.scale.type === 'wording')
    // The wide screen, laid out like the lab's own cupping screen: the
    // attributes as a table, the cups beside it with your radar under them,
    // then the flavours and your notes side by side.
    return (
      <div className="space-y-6">
        {!sample.hidden && <SampleInfo sample={sample} inline />}
        <div className="flex items-start gap-6">
          <section className="w-fit shrink-0 rounded-[14px] border-[0.5px] border-border bg-card px-5 pb-1 pt-3">
            <div className="flex items-baseline justify-between gap-6 border-b-[0.5px] border-border pb-2">
              <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{i.t('attributes')}</h3>
              {totalLine}
            </div>
            <div className={cn('grid', wordColumn ? 'grid-cols-[max-content_auto_auto] [&>*:nth-last-child(-n+3)]:border-b-0' : 'grid-cols-[max-content_auto] [&>*:nth-last-child(-n+2)]:border-b-0')}>
              {form.attributes.map((a, k) => (
                <AttributeRow
                  key={a.attribute}
                  attribute={a}
                  value={value.attributes[a.attribute] ?? null}
                  disabled={readOnly}
                  onChange={(v) => setAttribute(a.attribute, v)}
                  onOpen={readOnly ? undefined : () => setSheet(k)}
                  wordColumn={wordColumn}
                />
              ))}
            </div>
          </section>
          <div className="min-w-0 flex-1 space-y-4">
            <section className="rounded-[14px] border-[0.5px] border-border bg-card px-5 py-3">
              <div className="mb-2 flex items-center justify-between gap-2 border-b-[0.5px] border-border pb-2">
                <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{i.t('defects')}</h3>
                <CupDots cups={cups} defects={form.defects} value={value.cup_defects} />
              </div>
              {cupGrid}
            </section>
            <ScoreRadar form={form} scores={value.attributes} className="mx-auto max-w-[400px]" />
            {sample.grading && <GradingInfo grading={sample.grading} />}
          </div>
        </div>
        {scoreSheet}

        <div className="grid gap-6 lg:grid-cols-2">
          <Section title={i.t('aromas_flavors')}>{wheel}</Section>
          <Section title={i.t('notes')}>{notes}</Section>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {!sample.hidden && <SampleInfo sample={sample} />}
      {sample.grading && <GradingInfo grading={sample.grading} />}

      <Section title={i.t('attributes')} aside={totalLine}>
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
        {scoreSheet}
      </Section>

      <CupDrawer label={i.t('defects')} summary={<CupDots cups={cups} defects={form.defects} value={value.cup_defects} />}>
        {cupGrid}
      </CupDrawer>

      <section className="py-2">{wheel}</section>

      <Section title={i.t('notes')}>{notes}</Section>
    </div>
  )
}
