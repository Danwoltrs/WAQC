import type { CalibrationDefect } from '@/lib/calibration/types'
import type { CuppingData, CuppingDefect } from '@/lib/cupping/lab-card'
import type { ScoreLock } from '@/lib/cupping/score-lock'
import type { CupperSensory } from '@/lib/sensory'
import { sampleShortName } from '@/lib/sample-reference'
import type { SensoryConfig } from '@/components/cupping/commodity/use-sensory-card'
import type { AttributeWithScale } from '@/types/cupping-templates'
import type { TaintFaultDefect } from '@/types/taint-fault-configuration'
import type { CardTable } from '@/lib/cupping/card-table'
import { toCalibrationDefects } from './cup-marks'
import type { LocalCard } from './local-card'

export interface PhoneLotSource {
  id: string
  sample_type: string
  container_nr?: string | null
  ico_number?: string | null
  exporter_sample_number?: string | null
  offer_number?: string | null
  quality_spec?: { template?: { name_en?: string } | null } | null
  has_user_score?: boolean
  score_lock?: ScoreLock | null
  /** The cupping session the printed card numbers this lot by. */
  card_table?: CardTable | null
}

export interface PhoneLot {
  id: string
  number: number
  tableId: string | null
  title: string
  subtitle: string
  hasServerRow: boolean
  lock: ScoreLock | null
}

const TYPE_WORD: Record<string, string> = { pss: 'PSS', ss: 'SS', type: 'Type sample', specialty: 'Specialty' }

/** `index` is the lot's place among the lots with no card table (used only when it has none). */
export function toPhoneLot(sample: PhoneLotSource, index: number, qualityName: string | null): PhoneLot {
  const title = sampleShortName(sample) ?? 'Sample'
  const container = (sample.container_nr ?? '').trim()
  const first =
    sample.sample_type === 'ss' && container && container !== title
      ? container
      : TYPE_WORD[sample.sample_type] ?? sample.sample_type
  return {
    id: sample.id,
    number: sample.card_table?.number ?? index + 1,
    tableId: sample.card_table?.id ?? null,
    title,
    subtitle: [first, qualityName].filter(Boolean).join(' · '),
    hasServerRow: !!sample.has_user_score,
    lock: sample.score_lock ?? null,
  }
}

export interface PhoneTable {
  id: string | null
  label: string
  lotIds: string[]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A session date is a calendar day: read its own Y-M-D, never through Date and a time zone. */
function dayLabel(date: string | null): string | null {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})/.exec(date) : null
  if (!m) return null
  const month = MONTHS[Number(m[2]) - 1]
  return month ? `${Number(m[3])} ${month}` : null
}

export function tableLabel(date: string | null, count: number): string {
  const when = dayLabel(date) ?? 'Table'
  return `${when} · ${count} ${count === 1 ? 'lot' : 'lots'}`
}

/** Newest table first, its lots by card number; lots with no table last as one group, in page order. */
export function groupTables(samples: PhoneLotSource[]): PhoneTable[] {
  const byTable = new Map<string, PhoneLotSource[]>()
  const loose: PhoneLotSource[] = []
  for (const s of samples) {
    const t = s.card_table
    if (!t) loose.push(s)
    else byTable.set(t.id, [...(byTable.get(t.id) ?? []), s])
  }
  const tables = [...byTable.entries()]
    .map(([id, lots]) => ({
      id,
      date: lots[0].card_table?.date ?? null,
      lots: [...lots].sort((a, b) => (a.card_table?.number ?? 0) - (b.card_table?.number ?? 0)),
    }))
    // Stable: a tie keeps page order. A missing date counts as the oldest.
    .sort((a, b) => (a.date ?? '') === (b.date ?? '') ? 0 : (a.date ?? '') < (b.date ?? '') ? 1 : -1)
  const out: PhoneTable[] = tables.map((t) => ({
    id: t.id,
    label: tableLabel(t.date, t.lots.length),
    lotIds: t.lots.map((l) => l.id),
  }))
  if (loose.length) out.push({ id: null, label: tableLabel(null, loose.length), lotIds: loose.map((l) => l.id) })
  return out
}

export function openingLotId(samples: PhoneLotSource[]): string | null {
  return groupTables(samples)[0]?.lotIds[0] ?? null
}

/** The page's lots with `has_user_score` set on one; the same list when nothing changes, so React skips the render. */
export function withServerRow<T extends { id: string; has_user_score?: boolean }>(samples: T[], id: string): T[] {
  return samples.some(s => s.id === id && !s.has_user_score)
    ? samples.map(s => (s.id === id ? { ...s, has_user_score: true } : s))
    : samples
}

export interface LabCardStoreDeps {
  cupperId: string
  samples: PhoneLotSource[]
  activeId: string
  setActiveId: (id: string) => void
  emptyText: { title: string; body: string }
  cuppingDataMap: Map<string, CuppingData>
  setCuppingDataMap: (next: Map<string, CuppingData>) => void
  attributesMap: Map<string, AttributeWithScale[]>
  availableDefectsMap: Map<string, string[]>
  defectConfigsMap: Map<string, Map<string, TaintFaultDefect>>
  cupsPerSampleMap: Map<string, number>
  clientQualityMap: Map<string, { custom_name?: string }>
  flavorDescriptorMap: Map<string, string>
  setFlavorDescriptorMap: (update: (prev: Map<string, string>) => Map<string, string>) => void
  cuppingCommentsMap: Map<string, string>
  setCuppingCommentsMap: (update: (prev: Map<string, string>) => Map<string, string>) => void
  sensory: {
    configMap: Record<string, SensoryConfig>
    valueMap: Record<string, CupperSensory | null>
    setValue: (sampleId: string, v: CupperSensory) => void
    payloadFor: (sampleId: string) => CupperSensory | undefined
  }
  status: (sampleId: string) => 'pass' | 'fail' | 'pending'
  /** The server now has this cupper's row for the lot (`has_user_score`). */
  markServerRow: (sampleId: string) => void
  /** The page's own set, cleared on each load: lots whose phone card has been weighed. */
  reconciledLots: Set<string>
  /** The page's own set, cleared on each load: lots whose comments this cupper has written on. */
  commentsTouched: Set<string>
}

export interface LabCardStore {
  cupperId: string
  lots: PhoneLot[]
  tables: PhoneTable[]
  activeId: string
  setActiveId: (id: string) => void
  emptyText: { title: string; body: string }
  card: (id: string) => CuppingData | undefined
  attributes: (id: string) => AttributeWithScale[]
  offeredDefects: (id: string) => CalibrationDefect[]
  defectConfigs: (id: string) => Map<string, TaintFaultDefect>
  cups: (id: string) => number
  flavorDescriptor: (id: string) => string | null
  comments: (id: string) => string
  sensoryConfig: (id: string) => SensoryConfig | null
  sensoryValue: (id: string) => CupperSensory | null
  sensoryPayload: (id: string) => CupperSensory | undefined
  status: (id: string) => 'pass' | 'fail' | 'pending'
  setAttribute: (id: string, attribute: string, value: number | null) => void
  setDefects: (id: string, defects: CuppingDefect[]) => void
  setFlavorDescriptor: (id: string, value: string | null) => void
  setComments: (id: string, value: string) => void
  setSensory: (id: string, value: CupperSensory) => void
  localCard: (id: string, commentsTouched: boolean) => LocalCard | null
  restore: (id: string, card: LocalCard) => void
  markSaved: (id: string) => void
  reconciledLots: Set<string>
  /** Only these lots send `cupping_comments`; kept by the page, so it outlives a remount of the view. */
  commentsTouched: Set<string>
}

export function buildLabCardStore(deps: LabCardStoreDeps): LabCardStore {
  const qualityName = (s: PhoneLotSource): string | null =>
    deps.clientQualityMap.get(s.id)?.custom_name || s.quality_spec?.template?.name_en || null
  const emptyConfigs = new Map<string, TaintFaultDefect>()
  const defectConfigs = (id: string) => deps.defectConfigsMap.get(id) ?? emptyConfigs
  const flavorDescriptor = (id: string) => deps.flavorDescriptorMap.get(id) ?? null
  const comments = (id: string) => deps.cuppingCommentsMap.get(id) ?? ''
  const sensoryValue = (id: string) => deps.sensory.valueMap[id] ?? null

  const commit = () => deps.setCuppingDataMap(new Map(deps.cuppingDataMap))
  const applyAttribute = (data: CuppingData, attribute: string, value: number | null): boolean => {
    const row = data.attributes.find(a => a.attribute === attribute)
    if (!row) return false
    row.value = value
    return true
  }
  const putFlavor = (id: string, value: string | null) =>
    deps.setFlavorDescriptorMap(prev => {
      const next = new Map(prev)
      if (value === null) next.delete(id)
      else next.set(id, value)
      return next
    })
  const putComments = (id: string, value: string) =>
    deps.setCuppingCommentsMap(prev => new Map(prev).set(id, value))

  // A lot with no card table reads its place among the table-less lots only.
  let loose = 0
  const all = deps.samples.map((s) => toPhoneLot(s, s.card_table ? 0 : loose++, qualityName(s)))
  const tables = groupTables(deps.samples)
  const byId = new Map(all.map((l) => [l.id, l]))

  return {
    cupperId: deps.cupperId,
    lots: tables.flatMap((t) => t.lotIds.map((id) => byId.get(id)!)),
    tables,
    activeId: deps.activeId,
    setActiveId: deps.setActiveId,
    emptyText: deps.emptyText,
    card: id => deps.cuppingDataMap.get(id),
    attributes: id => deps.attributesMap.get(id) ?? [],
    offeredDefects: id => toCalibrationDefects(deps.availableDefectsMap.get(id) ?? [], defectConfigs(id)),
    defectConfigs,
    cups: id => deps.cupsPerSampleMap.get(id) ?? 10,
    flavorDescriptor,
    comments,
    sensoryConfig: id => deps.sensory.configMap[id] ?? null,
    sensoryValue,
    // Before the lot's config lands (the page does not await it), send the
    // answer as it stands: the save route re-resolves the profile and cleans
    // the picks. Leaving it out would let a restored card's 2xx drop them.
    sensoryPayload: id =>
      deps.sensory.configMap[id] === undefined ? deps.sensory.valueMap[id] ?? undefined : deps.sensory.payloadFor(id),
    status: id => deps.status(id),
    setAttribute: (id, attribute, value) => {
      const data = deps.cuppingDataMap.get(id)
      if (!data) return
      if (applyAttribute(data, attribute, value)) commit()
    },
    setDefects: (id, defects) => {
      const data = deps.cuppingDataMap.get(id)
      if (!data) return
      data.defects = defects
      commit()
    },
    setFlavorDescriptor: putFlavor,
    setComments: putComments,
    setSensory: (id, value) => deps.sensory.setValue(id, value),
    localCard: (id, commentsTouched) => {
      const data = deps.cuppingDataMap.get(id)
      if (!data) return null
      const attributes: Record<string, number | null> = {}
      for (const a of data.attributes) attributes[a.attribute] = a.value
      return {
        v: 1,
        attributes,
        flavor_descriptor: flavorDescriptor(id),
        defects: data.defects,
        comments: commentsTouched ? comments(id) : null,
        sensory: sensoryValue(id),
        updated_at: new Date().toISOString(),
      }
    },
    restore: (id, card) => {
      const data = deps.cuppingDataMap.get(id)
      if (data) {
        for (const [attribute, value] of Object.entries(card.attributes)) applyAttribute(data, attribute, value)
        data.defects = card.defects
        commit()
      }
      if (card.flavor_descriptor !== null) putFlavor(id, card.flavor_descriptor)
      if (card.comments !== null) putComments(id, card.comments)
      if (card.sensory !== null) deps.sensory.setValue(id, card.sensory)
    },
    markSaved: id => deps.markServerRow(id),
    reconciledLots: deps.reconciledLots,
    commentsTouched: deps.commentsTouched,
  }
}
