import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  attributeOutOfSpec,
  FLAVOR_DESCRIPTORS,
  parseSavedDefects,
  type CuppingData,
  type CuppingDefect,
  type CuppingScoreBody,
} from '@/lib/cupping/lab-card'
import type { CupperSensory } from '@/lib/sensory'
import type { AttributeWithScale } from '@/types/cupping-templates'
import type { TaintFaultDefect } from '@/types/taint-fault-configuration'
import { buildLabCardStore, type PhoneLotSource } from './lab-card-store'
import { LabPhoneView } from './lab-phone-view'

const ATTRIBUTES: AttributeWithScale[] = [
  {
    attribute: 'Fragrance',
    scale: { type: 'numeric', min: 0, max: 10, increment: 0.25 },
    validation_rule: { type: 'minimum', min_value: 6 },
  },
  { attribute: 'Flavor', scale: { type: 'numeric', min: 0, max: 10, increment: 0.25 } },
]

/** A lot as my-samples sends it, SAN included, which the view must never show. */
type LotFixture = PhoneLotSource & { tracking_number: string }

const lotFixture = (n: number, over: Partial<LotFixture> = {}): LotFixture => ({
  id: `lot-${n}`,
  tracking_number: `SAN-0000${n}/26`,
  sample_type: 'pss',
  exporter_sample_number: `EXP-${n}`,
  quality_spec: { template: { name_en: 'Brazil NY2' } },
  has_user_score: false,
  score_lock: null,
  ...over,
})

const threeLots = () => [lotFixture(1), lotFixture(2), lotFixture(3)]

interface HarnessProps {
  samples?: LotFixture[]
  defects?: Record<string, CuppingDefect[]>
  offered?: string[]
  configs?: Map<string, TaintFaultDefect>
  onFullPage?: () => void
}

/** The page's state as plain Maps, and a store rebuilt over them on every render, as the page does. */
function Harness({ samples = threeLots(), defects = {}, offered = [], configs = new Map(), onFullPage = () => {} }: HarnessProps) {
  const ids = samples.map((s) => s.id)
  const [activeId, setActiveId] = useState(ids[0] ?? '')
  const [cuppingDataMap, setCuppingDataMap] = useState(
    () =>
      new Map<string, CuppingData>(
        ids.map((id) => [
          id,
          { sample_id: id, attributes: ATTRIBUTES.map((a) => ({ attribute: a.attribute, value: null })), defects: defects[id] ?? [] },
        ]),
      ),
  )
  const [flavorDescriptorMap, setFlavorDescriptorMap] = useState(() => new Map<string, string>())
  const [cuppingCommentsMap, setCuppingCommentsMap] = useState(() => new Map<string, string>())
  const [sensoryValues, setSensoryValues] = useState<Record<string, CupperSensory | null>>({})
  const [fixed] = useState(() => ({
    attributesMap: new Map(ids.map((id) => [id, ATTRIBUTES])),
    availableDefectsMap: new Map(ids.map((id) => [id, offered])),
    defectConfigsMap: new Map(ids.map((id) => [id, configs])),
    cupsPerSampleMap: new Map<string, number>(),
    clientQualityMap: new Map<string, { custom_name?: string }>(),
  }))
  const status = (id: string): 'pass' | 'fail' | 'pending' => {
    const scored = cuppingDataMap.get(id)?.attributes.filter((a) => a.value !== null) ?? []
    if (!scored.length) return 'pending'
    const out = scored.some((a) => {
      const attribute = ATTRIBUTES.find((x) => x.attribute === a.attribute)
      return !!attribute && attributeOutOfSpec(attribute, a.value)
    })
    return out ? 'fail' : 'pass'
  }
  const store = buildLabCardStore({
    cupperId: 'cupper-1',
    samples,
    activeId,
    setActiveId,
    emptyText: { title: 'No samples assigned to you', body: "You don't have any samples assigned for cupping." },
    cuppingDataMap,
    setCuppingDataMap,
    ...fixed,
    flavorDescriptorMap,
    setFlavorDescriptorMap,
    cuppingCommentsMap,
    setCuppingCommentsMap,
    sensory: {
      configMap: {},
      valueMap: sensoryValues,
      setValue: (id, v) => setSensoryValues((m) => ({ ...m, [id]: v })),
      payloadFor: () => undefined,
    },
    status,
  })
  return <LabPhoneView store={store} onFullPage={onFullPage} />
}

const fetchMock = vi.fn()

/** Advance the clock and settle every pending fetch, inside act. */
const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

const sentBody = (call: number) =>
  JSON.parse(String((fetchMock.mock.calls[call][1] as RequestInit).body)) as CuppingScoreBody

const score = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  fetchMock.mockReset()
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) } as Response)
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('LabPhoneView', () => {
  it('numbers the lots and titles the one in view', () => {
    render(<Harness />)
    expect(screen.getByRole('tab', { name: '1' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: '2' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '3' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'EXP-1' })).toBeInTheDocument()
    expect(screen.getByText('PSS · Brazil NY2')).toBeInTheDocument()
  })

  it('never shows the SAN', () => {
    const { container } = render(<Harness />)
    expect(container.textContent).not.toContain('SAN-')
  })

  it("has none of the computer's staff tools", () => {
    render(<Harness />)
    expect(screen.queryByRole('button', { name: /Scan Cards|Validate|Generate Certificate|^Edit$/ })).toBeNull()
    expect(screen.queryByText(/Reports/)).toBeNull()
  })

  it('marks a started, unfinished lot as on this phone', async () => {
    render(<Harness />)
    score('Fragrance', '7')
    const firstTab = screen.getAllByRole('tab')[0]
    expect(within(firstTab).getByText('On this phone')).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByRole('status')).toHaveTextContent('On this phone')
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows an out-of-spec score in red', () => {
    render(<Harness />)
    score('Fragrance', '7')
    expect(screen.getByRole('textbox', { name: 'Fragrance' })).not.toHaveAttribute('aria-invalid')
    score('Fragrance', '5')
    expect(screen.getByRole('textbox', { name: 'Fragrance' })).toHaveAttribute('aria-invalid', 'true')
  })

  it('the Flavor row carries its descriptor', async () => {
    render(<Harness />)
    const cup = screen.getByRole('combobox', { name: 'Cup' })
    expect(within(cup).getAllByRole('option').map((o) => o.textContent)).toEqual(['Descriptor…', ...FLAVOR_DESCRIPTORS])
    fireEvent.change(cup, { target: { value: 'Rio' } })
    score('Fragrance', '7')
    expect(fetchMock).not.toHaveBeenCalled()
    score('Flavor', '7')
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody(0).flavor_descriptor).toBe('Rio')
  })

  it('sends cupping_comments only after the cupper writes one', async () => {
    render(<Harness />)
    score('Fragrance', '7')
    score('Flavor', '7')
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody(0)).not.toHaveProperty('cupping_comments')

    fireEvent.change(screen.getByRole('textbox', { name: 'Comments' }), { target: { value: 'Sweet' } })
    await flush(599)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await flush(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBody(1).cupping_comments).toBe('Sweet')
  })

  it('switching lot sends a finished card at once', async () => {
    render(<Harness samples={[lotFixture(1, { has_user_score: true }), lotFixture(2), lotFixture(3)]} />)
    score('Fragrance', '7')
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('tab', { name: '2' }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/samples/lot-1/cupping-score')
    expect(screen.getByRole('heading', { name: 'EXP-2' })).toBeInTheDocument()
    await flush()
  })

  it('a locked lot opens read-only with its message', () => {
    const message =
      'Cupping scores are locked and cannot be edited. Sample is locked after OCR scan validation. Quality fields can no longer be edited.'
    render(<Harness samples={[lotFixture(1, { score_lock: { locked: true, message } }), lotFixture(2), lotFixture(3)]} />)
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Fragrance' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Cup' })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: 'Comments' })).toBeDisabled()
  })

  it('Full page hands over to the computer layout', () => {
    const onFullPage = vi.fn()
    render(<Harness onFullPage={onFullPage} />)
    fireEvent.click(screen.getByRole('button', { name: 'Full page' }))
    expect(onFullPage).toHaveBeenCalledTimes(1)
  })

  it('hides the defects drawer when the quality lists none and the card has none', () => {
    render(<Harness />)
    expect(screen.queryByRole('button', { name: 'Defects' })).toBeNull()
    expect(screen.queryByText('Defects')).toBeNull()
  })

  it('lists defects the phone cannot place', () => {
    const phenol = parseSavedDefects({
      taints: [],
      faults: [
        { name: 'Phenol', cups_affected: 1, intensity: 4 },
        { name: 'Phenol', cups_affected: 2, intensity: 5 },
      ],
    })
    render(<Harness defects={{ 'lot-1': phenol }} />)
    expect(screen.getAllByText('Also on this card: Phenol — edit on the computer')).toHaveLength(2)
  })

  it("offers the quality's defects in its own steps, with no add-a-defect cell", async () => {
    const sour: TaintFaultDefect = {
      id: 'sour',
      name: 'Sour',
      taint_range: { min: 0, max: 2 },
      fault_range: { min: 2.5, max: 3 },
      max_intensity: 3,
      increment: 0.5,
      active: true,
      display_order: 1,
    }
    render(<Harness offered={['Sour']} configs={new Map([['Sour', sour]])} />)
    const drawer = screen.getByRole('button', { name: 'Defects' })
    fireEvent.keyDown(drawer, { key: 'Enter' })
    expect(drawer).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Cup 1: Clean' }))
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).queryByRole('button', { name: /add a defect/i })).toBeNull()
    expect(within(sheet).queryByText('Add a defect')).toBeNull()

    fireEvent.click(within(sheet).getByRole('button', { name: 'Sour' }))
    const steps = within(sheet).getByRole('group', { name: 'Sour: Intensity' })
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['0.5', '1', '1.5', '2', '2.5', '3'])
    fireEvent.click(within(steps).getByRole('button', { name: '1.5, Taint' }))
    await flush(400)
    expect(screen.getByRole('button', { name: 'Cup 1: Sour 1.5' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows the empty notice when no lot is assigned', () => {
    render(<Harness samples={[]} />)
    expect(screen.getByText('No samples assigned to you')).toBeInTheDocument()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Full page' })).toBeInTheDocument()
  })
})
