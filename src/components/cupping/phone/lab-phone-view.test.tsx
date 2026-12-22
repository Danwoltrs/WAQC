import { useRef, useState } from 'react'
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
import type { ScanReaderProps } from '@/components/cupping/scan/scan-reader'
import { buildLabCardStore, withServerRow, type PhoneLotSource } from './lab-card-store'
import { LabPhoneView } from './lab-phone-view'
import { readLocalCard, writeLocalCard, type LocalCard } from './local-card'

const readerProps: { current: ScanReaderProps | null } = { current: null }
const routerPush = vi.fn()

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: routerPush }) }))

vi.mock('@/components/cupping/scan/scan-reader', () => ({
  ScanReader: (props: ScanReaderProps) => {
    readerProps.current = props
    return props.open ? <div data-testid="scan-reader" /> : null
  },
}))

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

/** What a test does as the rest of the page would. The Harness fills it on every render. */
interface PageControl {
  /** The page's lots, as it holds them now. */
  lots: LotFixture[]
  /** Phone view on or off: off unmounts the view, as Full page or a rotation does. */
  setPhone: (on: boolean) => void
  /** An edit made on the full page: in place, then a new Map. */
  setScore: (id: string, attribute: string, value: number | null) => void
}

const pageControl = (): PageControl => ({ lots: [], setPhone: () => {}, setScore: () => {} })

interface HarnessProps {
  samples?: LotFixture[]
  defects?: Record<string, CuppingDefect[]>
  offered?: string[]
  configs?: Map<string, TaintFaultDefect>
  onFullPage?: () => void
  page?: PageControl
  specialtySessionId?: string | null
}

/** The page's state as plain Maps, and a store rebuilt over them on every render, as the page does. */
function Harness({ samples = threeLots(), defects = {}, offered = [], configs = new Map(), onFullPage = () => {}, page, specialtySessionId }: HarnessProps) {
  const ids = samples.map((s) => s.id)
  const [lots, setLots] = useState(samples)
  const [phone, setPhone] = useState(true)
  const reconciledLots = useRef(new Set<string>())
  const commentsTouched = useRef(new Set<string>())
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
  if (page) {
    page.lots = lots
    page.setPhone = setPhone
    page.setScore = (id, attribute, value) => {
      const row = cuppingDataMap.get(id)?.attributes.find((a) => a.attribute === attribute)
      if (row) row.value = value
      setCuppingDataMap(new Map(cuppingDataMap))
    }
  }
  const store = buildLabCardStore({
    cupperId: 'cupper-1',
    samples: lots,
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
    markServerRow: (id) => setLots((prev) => withServerRow(prev, id)),
    reconciledLots: reconciledLots.current,
    commentsTouched: commentsTouched.current,
  })
  return phone ? <LabPhoneView store={store} onFullPage={onFullPage} specialtySessionId={specialtySessionId} /> : null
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

/** The body last sent for one lot. */
const bodySentFor = (id: string) => {
  const calls = fetchMock.mock.calls.filter(([url]) => url === `/api/samples/${id}/cupping-score`)
  return JSON.parse(String((calls[calls.length - 1][1] as RequestInit).body)) as CuppingScoreBody
}

/** A phone card for the two test attributes. */
const phoneCard = (fragrance: number | null, flavor: number | null, comments: string | null = null): LocalCard => ({
  v: 1,
  attributes: { Fragrance: fragrance, Flavor: flavor },
  flavor_descriptor: null,
  defects: [],
  comments,
  sensory: null,
  updated_at: '2026-12-21T10:00:00.000Z',
})

beforeEach(() => {
  readerProps.current = null
  routerPush.mockReset()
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

describe('LabPhoneView tables', () => {
  const T1 = { id: 'T1', date: '2026-12-01T12:00:00Z' }
  const T2 = { id: 'T2', date: '2026-12-20T12:00:00Z' }
  const twoTables = () => [
    lotFixture(1, { card_table: { ...T1, number: 1 } }),
    lotFixture(2, { card_table: { ...T2, number: 1 } }),
    lotFixture(3, { card_table: { ...T1, number: 3 } }),
  ]

  it("shows only the active lot's table, with the card numbers on the tabs", () => {
    render(<Harness samples={twoTables()} />)
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual(['1', '3'])
    expect(screen.getByRole('heading', { name: 'EXP-1' })).toBeInTheDocument()
  })

  it("switches table from the picker and opens that table's first lot", () => {
    render(<Harness samples={twoTables()} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Table' }), { target: { value: 'T2' } })
    expect(screen.getByRole('heading', { name: 'EXP-2' })).toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(1)
  })

  it('has no table picker when the cupper has one table', () => {
    render(<Harness />)
    expect(screen.queryByRole('combobox', { name: 'Table' })).toBeNull()
  })
})

describe('LabPhoneView specialty link', () => {
  it('shows Specialty lots when a specialty session waits', () => {
    render(<Harness specialtySessionId="s1" />)
    expect(screen.getByRole('link', { name: 'Specialty lots' }).getAttribute('href')).toBe('/cupping/cva/s1')
  })

  it('shows Specialty lots on an empty queue too', () => {
    render(<Harness samples={[]} specialtySessionId="s1" />)
    expect(screen.getByRole('link', { name: 'Specialty lots' }).getAttribute('href')).toBe('/cupping/cva/s1')
  })

  it('no Specialty lots button without a waiting session', () => {
    render(<Harness specialtySessionId={null} />)
    expect(screen.queryByRole('link', { name: 'Specialty lots' })).toBeNull()
  })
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

  it('sends cupping_comments from a restored card only when that card holds them', async () => {
    writeLocalCard('cupper-1', 'lot-1', phoneCard(7, 7, null))
    writeLocalCard('cupper-1', 'lot-2', phoneCard(7, 7, 'x'))
    render(<Harness />)
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(bodySentFor('lot-1')).not.toHaveProperty('cupping_comments')
    expect(bodySentFor('lot-2').cupping_comments).toBe('x')
  })

  it('back from the full page, a lot keeps the newer score over the card kept on the phone', async () => {
    const page = pageControl()
    render(<Harness page={page} />)
    score('Fragrance', '7')
    expect(readLocalCard('cupper-1', 'lot-1')?.attributes.Fragrance).toBe(7)

    act(() => page.setPhone(false))
    act(() => page.setScore('lot-1', 'Fragrance', 7.5))
    act(() => page.setPhone(true))
    await flush()
    expect(screen.getByRole('textbox', { name: 'Fragrance' })).toHaveValue('7.5')
    expect(within(screen.getAllByRole('tab')[0]).getByText('On this phone')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()

    score('Flavor', '8')
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody(0).attributes).toEqual([
      { attribute: 'Fragrance', value: 7.5 },
      { attribute: 'Flavor', value: 8 },
    ])
  })

  it('back from the full page, a lot still unfinished keeps the newer score on its phone card', async () => {
    const page = pageControl()
    render(<Harness page={page} />)
    score('Fragrance', '7')
    act(() => page.setPhone(false))
    act(() => page.setScore('lot-1', 'Fragrance', 7.5))
    act(() => page.setPhone(true))
    await flush()
    fireEvent.change(screen.getByRole('textbox', { name: 'Comments' }), { target: { value: 'Sweet' } })
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readLocalCard('cupper-1', 'lot-1')?.attributes).toEqual({ Fragrance: 7.5, Flavor: null })
  })

  it('back from the full page, a comment written on the phone still goes out with the finished card', async () => {
    const page = pageControl()
    render(<Harness page={page} />)
    score('Fragrance', '7')
    fireEvent.change(screen.getByRole('textbox', { name: 'Comments' }), { target: { value: 'Sweet' } })
    act(() => page.setPhone(false))
    act(() => page.setPhone(true))
    await flush()
    expect(screen.getByRole('textbox', { name: 'Comments' })).toHaveValue('Sweet')

    score('Flavor', '8')
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody(0).cupping_comments).toBe('Sweet')
  })

  it('back from the full page, the next unfinished edit keeps the comment on the phone card', async () => {
    const page = pageControl()
    render(<Harness page={page} />)
    score('Fragrance', '7')
    fireEvent.change(screen.getByRole('textbox', { name: 'Comments' }), { target: { value: 'Sweet' } })
    act(() => page.setPhone(false))
    act(() => page.setPhone(true))
    await flush()

    score('Fragrance', '7.5')
    await flush(10_000)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(readLocalCard('cupper-1', 'lot-1')?.comments).toBe('Sweet')
  })

  it('a lot the server has saved goes on saving to the server after the view comes back', async () => {
    const page = pageControl()
    render(<Harness page={page} />)
    expect(page.lots[0].has_user_score).toBe(false)
    score('Fragrance', '7')
    score('Flavor', '7')
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(page.lots[0].has_user_score).toBe(true)
    expect(page.lots[1].has_user_score).toBe(false)

    act(() => page.setPhone(false))
    act(() => page.setPhone(true))
    await flush()
    score('Flavor', '')
    expect(within(screen.getAllByRole('tab')[0]).queryByText('On this phone')).toBeNull()
    await flush(599)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await flush(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBody(1).attributes).toEqual([
      { attribute: 'Fragrance', value: 7 },
      { attribute: 'Flavor', value: null },
    ])
    expect(readLocalCard('cupper-1', 'lot-1')).toBeNull()
  })

  it('marks a lot that failed to save on its tab, over its spec dot', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<Harness samples={[lotFixture(1, { has_user_score: true }), lotFixture(2), lotFixture(3)]} />)
    score('Fragrance', '7')
    await flush(600)
    const firstTab = screen.getAllByRole('tab')[0]
    expect(within(firstTab).getByText('Not saved')).toBeInTheDocument()
    expect(within(firstTab).queryByText('In spec')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: '2' }))
    await flush()
    expect(within(screen.getAllByRole('tab')[0]).getByText('Not saved')).toBeInTheDocument()
  })

  it('a quality defect without a taint range does not take the view down', () => {
    const sour = {
      id: 'sour',
      name: 'Sour',
      fault_range: { min: 0.5, max: 3 },
      max_intensity: 3,
      increment: 0.5,
      active: true,
      display_order: 1,
    } as unknown as TaintFaultDefect
    const marked: CuppingDefect = { id: 'phone:Sour', name: 'Sour', cups_affected: 1, intensity: 1, is_taint: false, cups: [2] }
    render(<Harness offered={['Sour']} configs={new Map([['Sour', sour]])} defects={{ 'lot-1': [marked] }} />)
    expect(screen.getByRole('heading', { name: 'EXP-1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Defects' })).toBeInTheDocument()
  })
})

describe('LabPhoneView scan button', () => {
  const T1 = { id: 'T1', date: '2026-12-01T12:00:00Z' }
  const T2 = { id: 'T2', date: '2026-12-20T12:00:00Z' }
  const twoTables = () => [
    lotFixture(1, { card_table: { ...T1, number: 1 } }),
    lotFixture(2, { card_table: { ...T2, number: 1 } }),
  ]

  it('the scan button sits on the lot title line and opens the reader', () => {
    render(<Harness />)
    const button = screen.getByRole('button', { name: 'Scan a card' })
    const title = screen.getByRole('heading', { name: 'EXP-1' })
    expect(title.parentElement).toBe(button.parentElement)
    expect(screen.queryByTestId('scan-reader')).toBeNull()
    fireEvent.click(button)
    expect(screen.getByTestId('scan-reader')).toBeInTheDocument()
    expect(readerProps.current?.queueIds).toBeUndefined()
    readerProps.current?.onGo('/cupping/cva/s1')
    expect(routerPush).toHaveBeenCalledWith('/cupping/cva/s1')
  })

  it('the reader can switch to a lot on another table', () => {
    render(<Harness samples={twoTables()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Scan a card' }))
    expect(readerProps.current?.here.map((l) => l.id).sort()).toEqual(['lot-1', 'lot-2'])
    expect(readerProps.current?.here.find((l) => l.id === 'lot-2')?.label).toBe('1 · EXP-2')
    act(() => readerProps.current?.onHere('lot-2'))
    expect(screen.getByRole('heading', { name: 'EXP-2' })).toBeInTheDocument()
  })

  it('no scan button while the score sheet is open', () => {
    render(<Harness />)
    expect(screen.getByRole('button', { name: 'Scan a card' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Score Fragrance' }))
    expect(screen.queryByRole('button', { name: 'Scan a card' })).toBeNull()
  })
})
