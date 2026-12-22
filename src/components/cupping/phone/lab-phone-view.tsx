'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AttributeInput } from '@/components/calibration/guest/attribute-input'
import { Brand, Notice } from '@/components/calibration/guest/shell'
import { useI18n } from '@/components/calibration/i18n-context'
import { SampleTabs } from '@/components/calibration/sample-tabs'
import { ScanButton } from '@/components/cupping/scan/scan-button'
import { ScanReader } from '@/components/cupping/scan/scan-reader'
import { ScoreSheet, type ScoreSheetText } from '@/components/cupping/score-sheet'
import { SensoryWheelDialog } from '@/components/sensory/sensory-wheel-dialog'
import {
  attributeOutOfSpec,
  buildScoreBody,
  FLAVOR_DESCRIPTORS,
  isCardFinished,
  isFlavorAttribute,
  specHint,
} from '@/lib/cupping/lab-card'
import { CUPPER_PICK_CAP, leafTerm, type CupperSensory } from '@/lib/sensory'
import { cn } from '@/lib/utils'
import { phoneDefectBuckets } from './cup-marks'
import type { LabCardStore } from './lab-card-store'
import { PhoneDefects } from './phone-defects'
import { usePhoneAutosave, type PhoneSaveState } from './use-phone-autosave'

const SAVE_TEXT: Record<PhoneSaveState, string> = {
  idle: '',
  local: 'On this phone',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
  locked: 'Locked',
}

/** The computer's score sheet words. */
const SHEET_TEXT: ScoreSheetText = {
  done: 'Done',
  previous: 'Previous attribute',
  next: 'Next attribute',
  yes: 'Yes',
  no: 'No',
  notScored: 'Not scored',
}

/** The lab has no bottom tab bar: the cup drawer sits on the safe area. */
const DOCK = { '--cal-dock': 'env(safe-area-inset-bottom, 0px)' } as CSSProperties

/**
 * A tab's mark: a red ring while the lot's last save failed, a hollow ring
 * while the card is only on this phone, else the lot's spec verdict.
 */
function StatusDot({ state, status }: { state: PhoneSaveState; status: 'pass' | 'fail' | 'pending' }) {
  if (state === 'error') {
    return (
      <>
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full border-[1.5px] border-[#ef4444]" />
        <span className="sr-only">Not saved</span>
      </>
    )
  }
  if (state === 'local') {
    return (
      <>
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full border-[1.5px] border-muted-foreground" />
        <span className="sr-only">On this phone</span>
      </>
    )
  }
  if (status === 'pending') return null
  const pass = status === 'pass'
  return (
    <>
      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: pass ? '#22c55e' : '#ef4444' }} />
      <span className="sr-only">{pass ? 'In spec' : 'Out of spec'}</span>
    </>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">{children}</h3>
}

/**
 * The lab's `/cupping` on a phone, put together from calibration's phone
 * pieces the way its guest app is: number tabs on top, the lot's title,
 * attributes that open the score sheet, one Aromas & flavors button, the
 * profile question, comments, and the cup defects in a drawer pinned to the
 * bottom. No Save button: every edit autosaves, and a card stays on this
 * phone until every attribute is scored.
 */
export function LabPhoneView({
  store,
  onFullPage,
  specialtySessionId,
}: {
  store: LabCardStore
  onFullPage: () => void
  specialtySessionId?: string | null
}) {
  const i = useI18n()
  const rootRef = useRef<HTMLDivElement>(null)
  /** Lots whose comments this cupper has written on: only those send `cupping_comments`. The page keeps it per load. */
  const touched = store.commentsTouched
  const [sheet, setSheet] = useState<number | null>(null)
  const [wheelOpen, setWheelOpen] = useState(false)
  const [readerOpen, setReaderOpen] = useState(false)
  const router = useRouter()
  const descriptorId = useId()
  const commentsId = useId()

  const autosave = usePhoneAutosave({
    cupperId: store.cupperId,
    lots: store.lots.map((l) => ({ id: l.id, hasServerRow: l.hasServerRow, lock: l.lock })),
    bodyFor: (id) => {
      const card = store.card(id)
      return card
        ? buildScoreBody({
            attributes: card.attributes,
            flavorDescriptor: store.flavorDescriptor(id),
            defects: phoneDefectBuckets(card.defects),
            comments: touched.has(id) ? store.comments(id) : undefined,
            sensory: store.sensoryPayload(id),
          })
        : null
    },
    localCardFor: (id) => store.localCard(id, touched.has(id)),
    finished: (id) => isCardFinished(store.attributes(id), store.card(id)?.attributes ?? []),
    restore: (id, c) => {
      store.restore(id, c)
      if (c.comments !== null) touched.add(id)
    },
    onSaved: store.markSaved,
    reconciled: store.reconciledLots,
  })

  const lot = store.lots.find((l) => l.id === store.activeId) ?? store.lots[0] ?? null
  const state: PhoneSaveState = lot ? autosave.stateOf(lot.id) : 'idle'

  const select = (next: string) => {
    if (!lot || next === lot.id) return
    autosave.leave(lot.id)
    store.setActiveId(next)
    setSheet(null)
    setWheelOpen(false)
    // The page scrolls inside MainLayout, not the window.
    rootRef.current?.scrollIntoView({ block: 'start' })
  }

  const header = (
    <header className="sticky top-0 z-20 border-b-[0.5px] border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      {/* Left room for MainLayout's menu button (fixed left-3, 40 px) */}
      <div className="mx-auto flex max-w-[760px] items-center gap-2 pb-2 pl-[60px] pr-4 pt-[max(10px,env(safe-area-inset-top))]">
        <Brand />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-[15px] font-bold text-[#333333] dark:text-foreground">Cupping</p>
          <p role="status" className={cn('min-h-[16px] truncate text-[12px] text-muted-foreground', state === 'error' && 'text-[#ef4444]')}>
            {SAVE_TEXT[state]}
          </p>
        </div>
        {specialtySessionId && (
          <Link
            href={`/cupping/cva/${specialtySessionId}`}
            className="flex h-9 shrink-0 items-center rounded-full border-[0.5px] border-border px-3 text-[13px]"
          >
            Specialty lots
          </Link>
        )}
        <button type="button" onClick={onFullPage} className="h-9 shrink-0 rounded-full border-[0.5px] border-border px-3 text-[13px]">
          Full page
        </button>
      </div>
      {lot && store.tables.length > 1 && (
        <div className="mx-auto flex max-w-[760px] items-center pb-2 pl-[60px] pr-4">
          <select
            aria-label="Table"
            value={store.tables.find((t) => t.id === lot.tableId)?.id ?? ''}
            onChange={(e) => {
              const next = store.tables.find((t) => (t.id ?? '') === e.target.value)
              if (next?.lotIds[0]) select(next.lotIds[0])
            }}
            className="h-9 min-w-0 max-w-full rounded-full border-[0.5px] border-border bg-card px-3 text-[13px] font-medium"
          >
            {store.tables.map((t) => (
              <option key={t.id ?? 'none'} value={t.id ?? ''}>{t.label}</option>
            ))}
          </select>
        </div>
      )}
      {lot && (
        <SampleTabs
          label="Lots"
          idPrefix="lab-tab-"
          fill
          active={lot.id}
          onSelect={select}
          className="border-b-0"
          innerClassName="mx-auto max-w-[760px] px-1"
          tabs={store.lots.filter((l) => l.tableId === lot.tableId).map((l) => ({
            id: l.id,
            number: l.number,
            children: <StatusDot state={autosave.stateOf(l.id)} status={store.status(l.id)} />,
          }))}
        />
      )}
    </header>
  )

  if (!lot) {
    return (
      <div ref={rootRef} style={DOCK}>
        {header}
        <Notice title={store.emptyText.title} body={store.emptyText.body} />
      </div>
    )
  }

  const id = lot.id
  const readOnly = !!lot.lock?.locked || state === 'locked'
  const attributes = store.attributes(id)
  const card = store.card(id)
  const valueOf = (name: string) => card?.attributes.find((a) => a.attribute === name)?.value ?? null
  const setAttribute = (name: string, v: number | null) => {
    store.setAttribute(id, name, v)
    autosave.changed(id)
  }

  const config = store.sensoryConfig(id)
  const sensory = store.sensoryValue(id)
  const picks = sensory?.picks ?? []
  const match = sensory?.profile_match ?? null
  const setSensory = (next: Partial<CupperSensory>) => {
    store.setSensory(id, { picks, profile_id: config?.profile?.id ?? null, profile_match: match, ...next })
    autosave.changed(id)
  }

  return (
    <div ref={rootRef} style={DOCK}>
      {header}
      <ScanReader
        open={readerOpen}
        onClose={() => setReaderOpen(false)}
        here={store.lots.map((l) => ({ id: l.id, label: `${l.number} · ${l.title}` }))}
        onHere={select}
        onGo={router.push}
      />
      {/* A div, not main: MainLayout's own <main> holds the page. */}
      <div className="mx-auto max-w-[760px] px-4 pb-[calc(140px+env(safe-area-inset-bottom))] pt-4">
        <div className="flex items-center gap-3">
          <h2 className="min-w-0 flex-1 truncate text-[22px] font-semibold leading-tight">{lot.title}</h2>
          {sheet === null && !wheelOpen && <ScanButton onClick={() => setReaderOpen(true)} />}
        </div>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{lot.subtitle}</p>

        {readOnly && (
          <p className="mt-3 rounded-[12px] bg-muted px-3 py-2 text-[13px] text-muted-foreground">
            {autosave.lockMessage(id) ?? lot.lock?.message}
          </p>
        )}

        <section className="mt-3 py-2">
          <SectionTitle>Attributes</SectionTitle>
          <div className="divide-y-[0.5px] divide-border">
            {attributes.map((a, k) => {
              const v = valueOf(a.attribute)
              return (
                <div key={a.attribute} className="py-2 first:pt-0 last:pb-0">
                  <AttributeInput
                    attribute={a}
                    value={v}
                    disabled={readOnly}
                    outOfSpec={attributeOutOfSpec(a, v)}
                    onChange={(next) => setAttribute(a.attribute, next)}
                    onOpen={readOnly ? undefined : () => setSheet(k)}
                  />
                  {isFlavorAttribute(a.attribute) && (
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <label htmlFor={`${descriptorId}-${k}`} className="text-[13px] font-medium text-muted-foreground">
                        Cup
                      </label>
                      <select
                        id={`${descriptorId}-${k}`}
                        value={store.flavorDescriptor(id) ?? ''}
                        disabled={readOnly}
                        onChange={(e) => {
                          store.setFlavorDescriptor(id, e.target.value || null)
                          autosave.changed(id)
                        }}
                        className="h-10 min-w-[10rem] rounded-xl border-[0.5px] border-border bg-background px-3 text-[16px] focus:border-[#556b2f] focus:outline-none focus:ring-2 focus:ring-[#556b2f]/25 disabled:opacity-60"
                      >
                        <option value="">Descriptor…</option>
                        {FLAVOR_DESCRIPTORS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        <ScoreSheet
          items={attributes.map((a) => ({
            key: a.attribute,
            label: a.attribute,
            hint: specHint(a.validation_rule),
            scale: a.scale,
            value: valueOf(a.attribute),
          }))}
          index={readOnly ? null : sheet}
          onIndexChange={setSheet}
          onChange={setAttribute}
          format={(n) => String(n)}
          text={SHEET_TEXT}
          accentClassName="bg-[#556b2f] text-white"
        />

        {config?.notesEnabled && (
          <section className="py-2">
            {picks.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {picks.map((p) => (
                  <span key={p.join('>')} className="rounded-full bg-muted px-3 py-1 text-[13px]">
                    {leafTerm(p)}
                  </span>
                ))}
              </div>
            )}
            {/* Calibration's button (sample-panel.tsx), with the lab's cap */}
            <button
              type="button"
              onClick={() => setWheelOpen(true)}
              className="relative flex h-12 w-full items-center justify-center rounded-full border-[0.5px] border-border bg-background text-[14px] font-medium hover:bg-muted/50"
            >
              {i.t('aromas_flavors')}
              <span className="absolute right-5 text-[12px] font-normal tabular-nums text-muted-foreground">{`${picks.length} of ${CUPPER_PICK_CAP}`}</span>
            </button>
            <SensoryWheelDialog
              open={wheelOpen}
              onOpenChange={setWheelOpen}
              title={i.t('aromas_flavors')}
              value={picks}
              cap={CUPPER_PICK_CAP}
              readOnly={readOnly}
              onSave={(next) => setSensory({ picks: next })}
            />
          </section>
        )}

        {config?.profile && (
          <section className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="text-[14px] font-medium">{`Matches profile: ${config.profile.name}`}</p>
              {config.profile.notes.length > 0 && (
                <p className="text-[12px] text-muted-foreground">{config.profile.notes.map((n) => leafTerm(n)).join(', ')}</p>
              )}
            </div>
            <div className="inline-flex rounded-full bg-muted p-1" role="group" aria-label="Matches profile">
              {([['Yes', true], ['No', false]] as const).map(([label, answer]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={match === answer}
                  disabled={readOnly}
                  onClick={() => setSensory({ profile_match: match === answer ? null : answer })}
                  className={cn(
                    'min-h-[36px] min-w-[64px] rounded-full px-4 text-[13px] font-medium disabled:opacity-60',
                    match === answer ? 'bg-background shadow-sm' : 'text-muted-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="py-2">
          <label htmlFor={commentsId} className="mb-3 block text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            Comments
          </label>
          {/* 16 px, so iOS does not zoom in on focus */}
          <textarea
            id={commentsId}
            value={store.comments(id)}
            disabled={readOnly}
            onChange={(e) => {
              store.setComments(id, e.target.value)
              touched.add(id)
              autosave.changed(id)
            }}
            rows={3}
            className="w-full resize-y rounded-[12px] border-[0.5px] border-border bg-background p-3 text-[16px] outline-none focus:ring-2 focus:ring-[#556b2f]/40 disabled:opacity-60"
          />
        </section>

        <PhoneDefects
          cups={store.cups(id)}
          offered={store.offeredDefects(id)}
          configs={store.defectConfigs(id)}
          defects={card?.defects ?? []}
          disabled={readOnly}
          onChange={(d) => {
            store.setDefects(id, d)
            autosave.changed(id)
          }}
        />
      </div>
    </div>
  )
}
