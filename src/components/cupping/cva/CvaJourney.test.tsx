import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { CvaJourney } from './CvaJourney'
import { createEmptyAssessment, type CvaAssessment } from '@/types/cva'
import { cataForPicks } from '@/lib/cva/flavor-wheel-data'

/**
 * The journey leaves for the picker once every lot in it is settled, so it
 * holds a router. Captured here so the tests can assert where it went.
 */
const routerPush = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}))
const wide = vi.hoisted(() => ({ value: false }))
vi.mock('@/components/calibration/guest/shell', async (orig) => ({
  ...(await orig<typeof import('@/components/calibration/guest/shell')>()),
  useWide: () => wide.value,
}))
const readerProps = vi.hoisted(() => ({ current: null as null | import('@/components/cupping/scan/scan-reader').ScanReaderProps }))
vi.mock('@/components/cupping/scan/scan-reader', async () => {
  const React = await import('react')
  return {
    ScanReader: (props: import('@/components/cupping/scan/scan-reader').ScanReaderProps) => {
      readerProps.current = props
      return props.open ? React.createElement('div', { 'data-testid': 'scan-reader' }) : null
    },
  }
})
/**
 * The describe overlay is code-split behind next/dynamic and drags the whole
 * 110-node wheel with it. These tests only need to know WHETHER it was opened
 * and on which group, so the dynamic import resolves to a stub that exposes
 * exactly that. (No JSX here: vi.mock is hoisted above the jsx-runtime import.)
 */
vi.mock('next/dynamic', async () => {
  const React = await import('react')
  return {
    default: () => (props: { open: boolean; group: string }) =>
      React.createElement('div', { 'data-testid': 'describe-overlay', 'data-open': props.open ? '1' : '0', 'data-group': props.group }),
  }
})

/** Stub the session API the hook calls: GET returns roster + assessments, PUT is a no-op. */
function stubFetch(samples: unknown[], assessments: Record<string, CvaAssessment> = {}, canFinalize = false) {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => ({
    ok: true,
    json: async () => (init?.method === 'PUT' ? {} : { samples, assessments, can_finalize: canFinalize }),
  })))
}

const reqSample = (id: string, ref: string, requiresDescriptors = true) => ({
  id,
  reference: ref,
  reference_secondary: null,
  reference_slug: ref.replace(/\//g, '_'),
  status: null,
  min_score: 84,
  requires_descriptors: requiresDescriptors,
})

const pill = () => screen.getByRole('button', { name: /^score (—|\d)/i })
const gateShown = () => screen.queryByText(/no descriptors recorded/i)
const onScoreStep = () => screen.queryByText('Roast level') === null   // RoastStep (step 0) gone
// onScoreStep only proves we left Roast — Score and Certify both satisfy it,
// so a regression that lands the gate on Certify instead of Score would slip
// past every existing assertion above. These two are mutually exclusive.
const onCertifyStep = () => screen.queryByText('Certify this lot') !== null
const scoreStepShown = () => screen.queryByText(/CVA score appears/i) !== null

async function renderReady(
  samples: unknown[],
  assessments: Record<string, CvaAssessment> = {},
  canFinalize = false,
) {
  stubFetch(samples, assessments, canFinalize)
  render(<CvaJourney sessionId="sess-1" />)
  await screen.findByRole('button', { name: /^score (—|\d)/i })   // header renders once ready
}

afterEach(() => { vi.unstubAllGlobals() })

describe('CvaJourney requires_descriptors reveal soft-gate', () => {
  it('the live-score pill jump into the score step raises the gate', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(pill())
    expect(gateShown()).toBeTruthy()
    expect(onScoreStep()).toBe(false)   // soft gate: did NOT advance
  })

  it('the progress-path "Score" jump raises the gate', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(screen.getByRole('button', { name: 'Score' }))
    expect(gateShown()).toBeTruthy()
  })

  it('the footer "Reveal score" button raises the gate', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(screen.getByRole('button', { name: 'Cups' }))      // jump to step 9, Cups — the step before Score (no gate)
    fireEvent.click(screen.getByRole('button', { name: /reveal score/i }))
    expect(gateShown()).toBeTruthy()
  })

  it('"Keep describing" closes the gate without advancing', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(pill())
    fireEvent.click(screen.getByRole('button', { name: /keep describing/i }))
    expect(gateShown()).toBeNull()
    expect(onScoreStep()).toBe(false)   // still on the roast step
  })

  it('"Reveal anyway" advances and is not re-asked for the same sample', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(pill())
    fireEvent.click(screen.getByRole('button', { name: /reveal anyway/i }))
    expect(gateShown()).toBeNull()
    expect(onScoreStep()).toBe(true)    // advanced to the score step

    // back to roast, then jump again — the per-sample ack suppresses the prompt
    fireEvent.click(screen.getByRole('button', { name: 'Roast' }))
    expect(screen.getByText('Roast level')).toBeTruthy()
    fireEvent.click(pill())
    expect(gateShown()).toBeNull()
    expect(onScoreStep()).toBe(true)
  })

  it('"Reveal anyway" lands on the Score step itself, not on Certify (a step now sits beyond it)', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(pill())
    fireEvent.click(screen.getByRole('button', { name: /reveal anyway/i }))
    expect(scoreStepShown()).toBe(true)
    expect(onCertifyStep()).toBe(false)
  })

  it('the gate re-arms per sample (acking one tab does not ack another)', async () => {
    await renderReady([reqSample('s1', 'BR-1/26'), reqSample('s2', 'BR-2/26')])
    fireEvent.click(pill())
    fireEvent.click(screen.getByRole('button', { name: /reveal anyway/i }))   // acks s1
    fireEvent.click(screen.getByRole('button', { name: /BR-2/ }))             // switch to s2 tab
    fireEvent.click(pill())
    expect(gateShown()).toBeTruthy()                                          // s2 still gated
  })

  it('does not gate once any descriptor exists (describeIsEmpty short-circuit)', async () => {
    const a = createEmptyAssessment()
    a.describe.intensities.acidity = 9
    await renderReady([reqSample('s1', 'BR-1/26')], { s1: a })
    fireEvent.click(pill())
    expect(gateShown()).toBeNull()
    expect(onScoreStep()).toBe(true)    // advanced straight through
  })
})

describe('CvaJourney Certify step is keyed per sample', () => {
  it('does not carry an open override draft (or its comment) across a tab switch', async () => {
    // requires_descriptors: false on both — this test is about the Certify
    // step's own identity across tabs, not the unrelated soft gate.
    await renderReady(
      [reqSample('s1', 'BR-1/26', false), reqSample('s2', 'BR-2/26', false)],
      {},
      true,
    )

    // Both samples sit at the Certify step. Under step-major the step is one
    // value for the table, so switching lots keeps it — which makes this the
    // COMMON case, not a contrived one: CertifyStep sits at the same JSX
    // position for every tab, and without its own `key` React would reuse the
    // mounted instance across a tab switch instead of remounting it.
    fireEvent.click(screen.getByRole('button', { name: 'Certify' }))   // the table -> step 12
    fireEvent.click(screen.getByRole('button', { name: /BR-2/ }))      // s2, still at Certify
    fireEvent.click(screen.getByRole('button', { name: /BR-1/ }))      // back to s1, still at Certify

    // Open an override on s1 and write a comment about it — do not submit.
    fireEvent.click(screen.getByRole('button', { name: /^override$/i }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'about lot A' } })
    expect(screen.getByRole('textbox')).toHaveValue('about lot A')

    // Switch to s2 without submitting. CertifyStep must remount fresh here —
    // s1's open form and its comment must not appear on s2's certify view.
    fireEvent.click(screen.getByRole('button', { name: /BR-2/ }))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /reject this lot/i })).toBeNull()

    // Re-opening Override on s2 starts from a clean field, not s1's text —
    // the audit-trail comment a cupper submits here must only ever be about
    // the sample it is submitted for.
    fireEvent.click(screen.getByRole('button', { name: /^override$/i }))
    expect(screen.getByRole('textbox')).toHaveValue('')
  })
})

/**
 * GET hands back a roster WITH a resolved session id — finalize takes
 * session_id literally, and without it handleCertify bails before it can
 * navigate anywhere. POST /finalize answers with a settled decision.
 */
function stubFetchWithFinalize(samples: unknown[], decision = 'approved') {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => ({
    ok: true,
    json: async () =>
      typeof url === 'string' && url.includes('/finalize')
        ? { decision }
        : init?.method === 'PUT'
          ? {}
          : { samples, assessments: {}, can_finalize: true, session_id: 'db-sess-1' },
  })))
}

/**
 * On the Certify step two buttons answer to "Certify": the progress-path jump
 * and the step's own action. The step renders below the path, so the action is
 * the last one.
 */
const certifyAction = () => {
  const all = screen.getAllByRole('button', { name: /^certify$/i })
  return all[all.length - 1]
}

describe('CvaJourney leaves the journey once every lot is settled', () => {
  it('returns to the picker after the only lot is certified', async () => {
    routerPush.mockClear()
    stubFetchWithFinalize([reqSample('s1', 'BR-1/26', false)])
    render(<CvaJourney sessionId="sess-1" />)
    await screen.findByRole('button', { name: /^score (—|\d)/i })

    fireEvent.click(screen.getByRole('button', { name: 'Certify' }))   // jump to the step
    fireEvent.click(certifyAction())

    await waitFor(() => expect(routerPush).toHaveBeenCalledWith('/cupping/cva'))
  })

  it('moves to the next undecided lot instead of abandoning the other tabs', async () => {
    // The journey is genuinely multi-sample. Walking out on the first certify
    // would strand every other lot mid-cup.
    routerPush.mockClear()
    stubFetchWithFinalize([reqSample('s1', 'BR-1/26', false), reqSample('s2', 'BR-2/26', false)])
    render(<CvaJourney sessionId="sess-1" />)
    await screen.findByRole('button', { name: /^score (—|\d)/i })

    fireEvent.click(screen.getByRole('button', { name: 'Certify' }))
    fireEvent.click(certifyAction())

    // Step-major: the table is at the certify stage, so s2 is offered its own
    // Certify — not sent back to Roast for sections it was tasted through
    // alongside s1. And nobody has left.
    await waitFor(() => expect(screen.getByRole('button', { name: /BR-2/ }).getAttribute('aria-current')).toBe('true'))
    expect(screen.queryByText('Roast level')).toBeNull()
    expect(screen.getByText('Certify this lot')).toBeInTheDocument()
    expect(routerPush).not.toHaveBeenCalled()
  })

  it('a lot already approved before the journey opened offers its certificate, not Certify', async () => {
    stubFetchWithFinalize([{ ...reqSample('s1', 'BR-1/26', false), status: 'approved' }])
    render(<CvaJourney sessionId="sess-1" />)
    await screen.findByRole('button', { name: /^score (—|\d)/i })
    fireEvent.click(screen.getByRole('button', { name: 'Certify' }))

    expect(screen.getByText(/already approved/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view certificate/i })).toHaveAttribute(
      'href', '/certificates?open=s1',
    )
  })
})

describe('CvaJourney breadcrumbs', () => {
  it('offers a way back out of a fullscreen route that has no app shell', async () => {
    await renderReady([reqSample('s1', 'BR-1/26', false)])
    expect(screen.getByRole('link', { name: 'Cupping' })).toHaveAttribute('href', '/cupping')
    expect(screen.getByRole('link', { name: 'Specialty (CVA)' })).toHaveAttribute('href', '/cupping/cva')
  })
})

describe('CvaJourney Describe button names its box and the remaining budget (locked decision 7)', () => {
  // The Aroma box is ONE list shared by fragrance and aroma (SCA-103 §6.3.1) and
  // §6.3.1 caps its BOXES at five — so the button says which box this section
  // feeds and how much of that shared budget is left, never a per-section total.
  const withPicks = (): CvaAssessment => {
    const a = createEmptyAssessment()
    const picks = [{ path: ['Fruity', 'Berry', 'Blueberry'] }]
    a.describe.aroma = { picks, cata: cataForPicks(picks).boxes }
    a.describe.flavor_aftertaste = { picks, cata: cataForPicks(picks).boxes, main_tastes: ['Sweet'] }
    return a
  }
  const next = () => fireEvent.click(screen.getByRole('button', { name: /^(begin tasting|next)$/i }))

  it('on a fragrance section: the Aroma box, boxes out of five', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')], { s1: withPicks() })
    next()   // Roast -> Fragrance
    expect(screen.getByRole('button', { name: /^aroma · 2 \/ 5 boxes/i })).toBeTruthy()
    expect(screen.queryByText('Describe this cup')).toBeNull()
  })

  it('on a flavor section: the Flavor & Aftertaste box, plus the two main tastes', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')], { s1: withPicks() })
    next(); next(); next()   // Roast -> Fragrance -> Aroma -> Flavor
    expect(screen.getByRole('button', { name: /^flavor & aftertaste · 2 \/ 5 boxes · tastes 1 \/ 2/i })).toBeTruthy()
  })
})

describe('CvaJourney Cups & uniformity step (SCA-104 §5.4; June spec §3.5, never built until now)', () => {
  const pathButtons = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent || '')
  const footer = () => screen.getByRole('button', { name: /^(begin tasting|next|reveal score|compare the panel)$/i })

  it('sits between Overall and Score in the progress path', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    const names = pathButtons()
    const overall = names.findIndex((n) => /^overall/i.test(n))
    const cups = names.findIndex((n) => /^cups/i.test(n))
    const score = names.findIndex((n) => /^score$/i.test(n) || /^score\b(?! —)(?!\s\d)/i.test(n))
    expect(cups).toBeGreaterThan(overall)
    expect(cups).toBeLessThan(score)
  })

  it('Overall no longer reveals the score — Cups does', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(screen.getByRole('button', { name: 'Overall' }))
    expect(footer()).toHaveTextContent(/^next$/i)
    fireEvent.click(screen.getByRole('button', { name: 'Cups' }))
    expect(footer()).toHaveTextContent(/reveal score/i)
  })

  it('marking a defective cup with its type is saved on the assessment', async () => {
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(screen.getByRole('button', { name: 'Cups' }))
    const cup4 = () => screen.getByRole('button', { name: /^cup 4 /i })
    fireEvent.click(cup4()); fireEvent.click(cup4())
    fireEvent.click(screen.getByRole('button', { name: /^potato$/i }))
    await waitFor(() => {
      const puts = (fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([, init]) => init?.method === 'PUT')
      expect(puts.length).toBeGreaterThan(0)
      const body = JSON.parse((puts[puts.length - 1][1] as RequestInit).body as string)
      expect(body.assessment.cups).toEqual({ non_uniform: [4], defective: [{ cup: 4, type: 'potato' }] })
    })
  })
})

describe('CvaJourney persists the cooled intensity (SCA-103 §6.2)', () => {
  it('the second mark lands in intensities_final on the saved assessment, the original untouched', async () => {
    const a = createEmptyAssessment()
    a.sections.fragrance = { impression: 6 }   // the Cooled toggle appears once a rating exists
    a.describe.intensities.fragrance = 8
    await renderReady([reqSample('s1', 'BR-1/26')], { s1: a })
    fireEvent.click(screen.getByRole('button', { name: /^(begin tasting)$/i }))   // Roast -> Fragrance
    fireEvent.click(screen.getByLabelText(/changed as it cooled/i))
    fireEvent.keyDown(screen.getByRole('slider', { name: /intensity/i }), { key: 'End' })
    await waitFor(() => {
      const puts = (fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([, init]) => init?.method === 'PUT')
      expect(puts.length).toBeGreaterThan(0)
      const body = JSON.parse((puts[puts.length - 1][1] as RequestInit).body as string)
      expect(body.assessment.describe.intensities.fragrance).toBe(8)
      expect(body.assessment.describe.intensities_final.fragrance).toBe(15)
    })
  })
})

describe('CvaJourney step-major navigation (SCA-102 §7; locked decision 2)', () => {
  const rated = (): CvaAssessment => {
    const a = createEmptyAssessment()
    a.sections.aroma = { impression: 7 }
    return a
  }

  it('the section is the page: switching lots stays on it', async () => {
    await renderReady([reqSample('s1', 'BR-1/26'), reqSample('s2', 'BR-2/26')])
    fireEvent.click(screen.getByRole('button', { name: 'Aroma' }))
    expect(screen.getByRole('heading', { name: 'Aroma' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /BR-2/ }))
    expect(screen.getByRole('heading', { name: 'Aroma' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /BR-2/ }).getAttribute('aria-current')).toBe('true')
  })

  it('the lot strip says who is rated for THIS section', async () => {
    await renderReady([reqSample('s1', 'BR-1/26'), reqSample('s2', 'BR-2/26')], { s1: rated() })
    fireEvent.click(screen.getByRole('button', { name: 'Aroma' }))
    expect(screen.getByRole('button', { name: /BR-1\/26 · rated/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /BR-2\/26 · not rated/i })).toBeInTheDocument()
    // a different section, a different answer
    fireEvent.click(screen.getByRole('button', { name: 'Flavor' }))
    expect(screen.getByRole('button', { name: /BR-1\/26 · not rated/i })).toBeInTheDocument()
  })

  it('off a section step the strip goes back to the lot\'s overall status, not a per-section answer', async () => {
    await renderReady([reqSample('s1', 'BR-1/26'), reqSample('s2', 'BR-2/26')], { s1: rated() })
    expect(screen.queryByRole('button', { name: /· (not )?rated/i })).toBeNull()   // Roast step
  })
})

describe('CvaJourney — picking an impression stays on the section (Daniel 2026-09-09: "dont go to the next screen right after")', () => {
  it('a rating does not advance; the readout appears under the title and Next is still the way on', async () => {
    await renderReady([reqSample('s1', 'BR-1/26', false)])
    fireEvent.click(screen.getByRole('button', { name: /^begin tasting$/i }))   // Roast -> Fragrance
    fireEvent.click(screen.getByRole('button', { name: /impression 7/i }))
    expect(screen.getByRole('heading', { name: 'Fragrance' })).toBeInTheDocument()
    expect(screen.getByTestId('impression-readout')).toHaveTextContent('7 · Moderately High')
    fireEvent.click(screen.getByRole('button', { name: /^next$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^skip$/i }))   // the aroma list is empty: the wheel is offered first
    expect(screen.getByRole('heading', { name: 'Aroma' })).toBeInTheDocument()
  })
})

describe('CvaJourney — before leaving a section whose list is still empty, offer the wheel (Daniel 2026-09-09; "user can skip too")', () => {
  const overlay = () => screen.queryByTestId('describe-overlay')
  const nudge = () => screen.queryByRole('dialog', { name: /add .* first\?/i })
  const next = () => fireEvent.click(screen.getByRole('button', { name: /^next$/i }))
  const toFragrance = () => fireEvent.click(screen.getByRole('button', { name: /^begin tasting$/i }))

  it('Next on Fragrance with no aromas yet asks; Skip moves on to Aroma', async () => {
    await renderReady([reqSample('s1', 'BR-1/26', false)])
    toFragrance(); next()
    expect(nudge()).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Fragrance' })).toBeInTheDocument()   // not gone yet
    fireEvent.click(screen.getByRole('button', { name: /^skip$/i }))
    expect(nudge()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Aroma' })).toBeInTheDocument()
  })

  it('"Open the wheel" opens the overlay on this section\'s group and stays on the section; the second Next does not ask again', async () => {
    await renderReady([reqSample('s1', 'BR-1/26', false)])
    toFragrance(); next()
    fireEvent.click(screen.getByRole('button', { name: /open the wheel/i }))
    expect(nudge()).toBeNull()
    expect(overlay()?.getAttribute('data-open')).toBe('1')
    expect(overlay()?.getAttribute('data-group')).toBe('aroma')
    expect(screen.getByRole('heading', { name: 'Fragrance' })).toBeInTheDocument()
    next()
    expect(nudge()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Aroma' })).toBeInTheDocument()
  })

  it('a section whose list already has a note is not asked', async () => {
    const a = createEmptyAssessment()
    const picks = [{ path: ['Fruity', 'Berry', 'Blueberry'] }]
    a.describe.aroma = { picks, cata: cataForPicks(picks).boxes }
    await renderReady([reqSample('s1', 'BR-1/26', false)], { s1: a })
    toFragrance(); next()
    expect(nudge()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Aroma' })).toBeInTheDocument()
  })

  it('it goes for every list — Flavor asks about flavors, Mouthfeel about its descriptors — but Acidity has no wheel and is not asked', async () => {
    await renderReady([reqSample('s1', 'BR-1/26', false)])
    fireEvent.click(screen.getByRole('button', { name: 'Flavor' }))
    next()
    expect(screen.getByRole('dialog', { name: /add flavors first\?/i })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^skip$/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Acidity' }))
    next()
    expect(nudge()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sweetness' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mouthfeel' }))
    next()
    expect(screen.getByRole('dialog', { name: /add mouthfeel descriptors first\?/i })).toBeTruthy()
  })

  it('a jump along the progress path is deliberate navigation and is never interrupted', async () => {
    await renderReady([reqSample('s1', 'BR-1/26', false)])
    toFragrance()
    fireEvent.click(screen.getByRole('button', { name: 'Overall' }))
    expect(nudge()).toBeNull()
    expect(screen.getByRole('heading', { name: 'Overall' })).toBeInTheDocument()
  })
})

describe('CvaJourney lot tabs', () => {
  it('numbers the lot tabs by their place in the session', async () => {
    await renderReady([reqSample('s1', 'EXP-1'), reqSample('s2', 'EXP-2')])
    const tab = screen.getByRole('button', { name: /^2 · EXP-2/ })
    expect(tab.textContent).toContain('2 · EXP-2')
    expect(tab.getAttribute('aria-label')?.startsWith('2 · EXP-2')).toBe(true)
  })
})

describe('CvaJourney address', () => {
  // A scanned card opens the journey with ?lot=<id>. Kept in the address, a
  // reload after switching tabs reopened the scanned lot instead of the one
  // being cupped; /cupping drops its ?lot= once used, and so does this.
  const at = (url: string) => window.history.replaceState(null, '', url)
  const address = () => window.location.pathname + window.location.search
  afterEach(() => at('/'))

  async function openScanned(url: string, lot: string) {
    at(url)
    stubFetch([reqSample('s1', 'EXP-1'), reqSample('s2', 'EXP-2')])
    render(<CvaJourney sessionId="sess-1" initialLotId={lot} />)
    await screen.findByRole('button', { name: /^score (—|\d)/i })
  }

  it('drops ?lot= once the scanned lot is open, keeping any other parameter', async () => {
    await openScanned('/cupping/cva/sess-1?lot=s2&view=table', 's2')
    await waitFor(() => expect(address()).toBe('/cupping/cva/EXP-2?view=table'))
  })

  it('a reload after a tab switch reopens the lot being cupped, not the scanned one', async () => {
    await openScanned('/cupping/cva/sess-1?lot=s2', 's2')
    fireEvent.click(screen.getByRole('button', { name: /^1 · EXP-1/ }))
    await waitFor(() => expect(address()).toBe('/cupping/cva/EXP-1'))
  })

  it('drops ?lot= even when the address already names the lot', async () => {
    await openScanned('/cupping/cva/EXP-2?lot=s2', 's2')
    await waitFor(() => expect(address()).toBe('/cupping/cva/EXP-2'))
  })
})

describe('CvaJourney score lock', () => {
  it("shows a locked lot's reason and sends no save", async () => {
    const msg = 'Cupping scores are locked and cannot be edited. Locked 7 days after the certificate.'
    await renderReady([{ ...reqSample('s1', 'BR-1/26'), score_lock: { locked: true, message: msg } }])
    expect(screen.getByText(msg)).toBeTruthy()
    // A real edit on the roast step (the first screen), then wait past the 700 ms debounce.
    fireEvent.click(screen.getByRole('button', { name: /^Light/ }))
    await new Promise((r) => setTimeout(r, 1000))
    const puts = (fetch as ReturnType<typeof vi.fn>).mock.calls.filter(([, init]) => init?.method === 'PUT')
    expect(puts).toHaveLength(0)
  })
})

describe('CvaJourney Commodity lots link', () => {
  it('offers Commodity lots on a phone', async () => {
    wide.value = false
    await renderReady([reqSample('s1', 'BR-1/26')])
    expect(screen.getByRole('link', { name: 'Commodity lots' }).getAttribute('href')).toBe('/cupping')
  })

  it('no Commodity lots button on a wide screen', async () => {
    wide.value = true
    await renderReady([reqSample('s1', 'BR-1/26')])
    expect(screen.queryByRole('link', { name: 'Commodity lots' })).toBeNull()
    wide.value = false
  })
})

describe('CvaJourney scan button', () => {
  const scanButton = () => screen.queryByRole('button', { name: 'Scan a card' })

  it('the scan button sits in the header beside the reference and opens the reader', async () => {
    wide.value = false
    await renderReady([reqSample('s1', 'BR-1/26'), reqSample('s2', 'BR-2/26')])
    const header = screen.getByRole('banner')
    expect(header.contains(scanButton())).toBe(true)
    const reference = screen.getByTestId('phone-reference')
    expect(reference.textContent).toBe('BR-1/26')
    expect(reference.className).toContain('sm:hidden')
    expect(reference.nextElementSibling).toBe(scanButton())
    expect(screen.getByText('Specialty CVA').closest('div')?.className).toContain('hidden')
    expect(screen.queryByTestId('scan-reader')).toBeNull()
    fireEvent.click(scanButton()!)
    expect(screen.getByTestId('scan-reader')).toBeTruthy()
    expect(readerProps.current?.here).toEqual([
      { id: 's1', label: '1 · BR-1/26' },
      { id: 's2', label: '2 · BR-2/26' },
    ])
    readerProps.current?.onGo('/cupping')
    expect(routerPush).toHaveBeenCalledWith('/cupping')
  })

  it('the CVA reader also checks the commodity queue', async () => {
    wide.value = false
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(scanButton()!)
    expect(typeof readerProps.current?.queueIds).toBe('function')
  })

  it('no scan button while the describe overlay is open', async () => {
    wide.value = false
    await renderReady([reqSample('s1', 'BR-1/26')])
    fireEvent.click(screen.getByRole('button', { name: /^(begin tasting|next)$/i }))   // Roast -> Fragrance
    expect(scanButton()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^aroma · /i }))
    expect(screen.getByTestId('describe-overlay').getAttribute('data-open')).toBe('1')
    expect(scanButton()).toBeNull()
  })

  it('no scan button on a wide screen', async () => {
    wide.value = true
    await renderReady([reqSample('s1', 'BR-1/26')])
    expect(scanButton()).toBeNull()
    wide.value = false
  })
})
