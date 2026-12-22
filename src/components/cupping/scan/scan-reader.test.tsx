import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScanButton } from './scan-button'
import { SCAN_COOLDOWN_MS, ScanReader } from './scan-reader'
import type { ScanLot } from './route-scan'
import type { CameraStatus } from './use-qr-camera'

const camera = vi.hoisted(() => ({
  onCode: null as null | ((text: string) => void),
  active: false,
  status: 'reading' as CameraStatus,
}))
vi.mock('./use-qr-camera', () => ({
  useQrCamera: (opts: { active: boolean; onCode: (text: string) => void }) => {
    camera.onCode = opts.onCode
    camera.active = opts.active
    return { videoRef: { current: null }, status: camera.status }
  },
}))

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

const LOT = '3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b'
const OTHER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
const THIRD = '5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f'
const SESSION = '0d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a'
const link = (id: string) => `https://qc.wolthers.com/cupping?lot=${id}`
const here: ScanLot[] = [{ id: LOT, label: '3 · PSS 5149/26' }]

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

/** Lets pending promises settle; works under fake timers too. */
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** A frame read by the camera, then the reader's async routing settles. */
async function read(text: string) {
  await act(async () => {
    camera.onCode?.(text)
    await settle()
  })
}

function setup(over: Partial<Parameters<typeof ScanReader>[0]> = {}) {
  const props = {
    open: true,
    onClose: vi.fn(),
    here,
    onHere: vi.fn(),
    onGo: vi.fn(),
    findCvaSession: vi.fn<(id: string) => Promise<string | null>>().mockResolvedValue(null),
    ...over,
  }
  const view = render(<ScanReader {...props} />)
  return { ...view, props }
}

let vibrate: ReturnType<typeof vi.fn>

beforeEach(() => {
  camera.onCode = null
  camera.active = false
  camera.status = 'reading'
  toast.mockReset()
  vibrate = vi.fn(() => true)
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete (navigator as unknown as Record<string, unknown>).vibrate
})

describe('ScanReader', () => {
  it('a card in this screen: switches, confirms with its label, vibrates, closes', async () => {
    const { props } = setup()
    expect(camera.active).toBe(true)
    expect(screen.getByText("Point at a card's QR")).toBeInTheDocument()
    await read(link(LOT.toUpperCase()))
    expect(props.onHere).toHaveBeenCalledWith(LOT)
    expect(toast).toHaveBeenCalledWith({ title: '3 · PSS 5149/26' })
    expect(vibrate).toHaveBeenCalled()
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(props.onGo).not.toHaveBeenCalled()
  })

  it('the same code is acted on once within the cooldown', async () => {
    vi.useFakeTimers()
    const { props } = setup()
    await read(link(LOT))
    await read(link(LOT))
    act(() => { vi.advanceTimersByTime(SCAN_COOLDOWN_MS - 100) })
    await read(link(LOT))
    expect(props.onHere).toHaveBeenCalledTimes(1)
  })

  it('a card not found is checked again only after the cooldown', async () => {
    vi.useFakeTimers()
    const { props } = setup({ here: [] })
    await read(link(LOT))
    await read(link(LOT))
    act(() => { vi.advanceTimersByTime(SCAN_COOLDOWN_MS - 100) })
    await read(link(LOT))
    expect(props.findCvaSession).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledTimes(1)

    act(() => { vi.advanceTimersByTime(200) })
    await read(link(LOT))
    expect(props.findCvaSession).toHaveBeenCalledTimes(2)
    expect(toast).toHaveBeenCalledTimes(2)
  })

  it('once it has switched, further cards are ignored until it opens again', async () => {
    const two: ScanLot[] = [...here, { id: OTHER, label: '4 · PSS 5150/26' }]
    const { props, rerender } = setup({ here: two })
    await read(link(LOT))
    expect(props.onHere).toHaveBeenCalledWith(LOT)
    expect(props.onClose).toHaveBeenCalledTimes(1)

    // Frames keep coming until the parent's close renders: card B is in view.
    await read(link(OTHER))
    await read(link(THIRD))
    expect(props.onHere).toHaveBeenCalledTimes(1)
    expect(props.onHere).not.toHaveBeenCalledWith(OTHER)
    expect(props.findCvaSession).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(props.onClose).toHaveBeenCalledTimes(1)

    rerender(<ScanReader {...props} open={false} />)
    rerender(<ScanReader {...props} open />)
    await read(link(OTHER))
    expect(props.onHere).toHaveBeenCalledTimes(2)
    expect(props.onHere).toHaveBeenLastCalledWith(OTHER)
    expect(toast).toHaveBeenLastCalledWith({ title: '4 · PSS 5150/26' })
  })

  it('once it has gone to a lot, further cards are ignored', async () => {
    const findCvaSession = vi.fn(async (id: string) => (id === LOT ? SESSION : null))
    const { props } = setup({ here: [{ id: OTHER, label: '4 · PSS 5150/26' }], findCvaSession })
    await read(link(LOT))
    expect(props.onGo).toHaveBeenCalledWith(`/cupping/cva/${SESSION}?lot=${LOT}`)

    await read(link(OTHER))
    await read(link(THIRD))
    expect(props.onGo).toHaveBeenCalledTimes(1)
    expect(props.onHere).not.toHaveBeenCalled()
    expect(findCvaSession).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalled()
    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('a second card read while a lookup is out is ignored', async () => {
    const lookup = deferred<string | null>()
    const findCvaSession = vi.fn(() => lookup.promise)
    const { props } = setup({ here: [], findCvaSession })
    await read(link(LOT))
    await read(link(OTHER))
    await read(link(OTHER))
    expect(findCvaSession).toHaveBeenCalledTimes(1)
    expect(findCvaSession).toHaveBeenCalledWith(LOT)

    await act(async () => { lookup.resolve(SESSION); await settle() })
    expect(props.onGo).toHaveBeenCalledTimes(1)
    expect(props.onGo).toHaveBeenCalledWith(`/cupping/cva/${SESSION}?lot=${LOT}`)
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalled()
    expect(findCvaSession).toHaveBeenCalledTimes(1)
  })

  it('a lot on the commodity queue goes to /cupping', async () => {
    const queueIds = vi.fn(async () => [LOT])
    const { props } = setup({ here: [], queueIds })
    await read(link(LOT))
    expect(props.onGo).toHaveBeenCalledWith(`/cupping?lot=${LOT}`)
    expect(props.findCvaSession).not.toHaveBeenCalled()
  })

  it('a lookup that returns after the reader closed is dropped', async () => {
    const lookup = deferred<string | null>()
    const { props, rerender } = setup({ here: [], findCvaSession: () => lookup.promise })
    await read(link(LOT))
    rerender(<ScanReader {...props} open={false} />)
    await act(async () => { lookup.resolve(SESSION); await settle() })
    expect(props.onGo).not.toHaveBeenCalled()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('a parent re-render while a lookup is out keeps it', async () => {
    const lookup = deferred<string | null>()
    const { props, rerender } = setup({ here: [], findCvaSession: () => lookup.promise })
    await read(link(LOT))
    const onGo = vi.fn()
    rerender(<ScanReader {...props} here={[]} onGo={onGo} />)
    await act(async () => { lookup.resolve(SESSION); await settle() })
    expect(onGo).toHaveBeenCalledWith(`/cupping/cva/${SESSION}?lot=${LOT}`)
  })

  it('not a card: shows "Not a cupping card" and keeps reading', async () => {
    const { props } = setup()
    await read('hello there')
    expect(screen.getByText('Not a cupping card')).toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()

    await read(link(LOT))
    expect(props.onHere).toHaveBeenCalledWith(LOT)
  })

  it('missing: the toast, and the reader stays open', async () => {
    const { props } = setup({ here: [] })
    await read(link(LOT))
    expect(toast).toHaveBeenCalledWith({
      title: "This lot isn't in your cupping list.",
      description: 'It may be finished, or not assigned to you.',
    })
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onGo).not.toHaveBeenCalled()
    expect(camera.active).toBe(true)
  })

  it('failed: shows "Could not check this lot. Try again."', async () => {
    const { props } = setup({ here: [], findCvaSession: async () => { throw new Error('down') } })
    await read(link(LOT))
    expect(screen.getByText('Could not check this lot. Try again.')).toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('camera refused: shows the settings line', () => {
    camera.status = 'denied'
    setup()
    expect(screen.getByText("Allow the camera for this site in your phone's settings.")).toBeInTheDocument()
  })

  it('closes from its close button', () => {
    const { props } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Close scanner' }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('closed: renders nothing', () => {
    const { container } = setup({ open: false })
    expect(container).toBeEmptyDOMElement()
    expect(camera.active).toBe(false)
  })
})

describe('ScanButton', () => {
  it('is a labelled button that opens the reader', () => {
    const onClick = vi.fn()
    render(<ScanButton onClick={onClick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Scan a card' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
