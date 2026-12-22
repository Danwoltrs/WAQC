import { act, cleanup, render, screen } from '@testing-library/react'
import jsQR from 'jsqr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useQrCamera } from './use-qr-camera'

vi.mock('jsqr', () => ({ default: vi.fn(() => null) }))
const decode = vi.mocked(jsQR)

/** A camera stream whose single track records being stopped. */
function fakeStream() {
  const track = { stop: vi.fn() }
  return { track, stream: { getTracks: () => [track] } as unknown as MediaStream }
}

let getUserMedia: ReturnType<typeof vi.fn>
let streams: ReturnType<typeof fakeStream>[]
let frames: Map<number, FrameRequestCallback>
let nextFrame: number
let visibility: DocumentVisibilityState

/** Runs every queued animation frame once (the loop queues the next one). */
function runFrames() {
  const queued = [...frames.values()]
  frames.clear()
  queued.forEach((cb) => cb(0))
}

function setVisibility(next: DocumentVisibilityState) {
  visibility = next
  document.dispatchEvent(new Event('visibilitychange'))
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

/** Overrides a property for one test; afterEach puts the original back. */
const restores: (() => void)[] = []
function override(target: object, key: string, descriptor: PropertyDescriptor) {
  const own = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { configurable: true, ...descriptor })
  restores.push(() => {
    if (own) Object.defineProperty(target, key, own)
    else delete (target as Record<string, unknown>)[key]
  })
}

function Harness({ active, onCode }: { active: boolean; onCode: (text: string) => void }) {
  const { videoRef, status } = useQrCamera({ active, onCode })
  return (
    <>
      <video ref={videoRef} data-testid="video" />
      <p data-testid="status">{status}</p>
    </>
  )
}

beforeEach(() => {
  streams = []
  getUserMedia = vi.fn(async () => {
    const s = fakeStream()
    streams.push(s)
    return s.stream
  })
  override(navigator, 'mediaDevices', { value: { getUserMedia } })

  frames = new Map()
  nextFrame = 1
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextFrame++
    frames.set(id, cb)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })

  visibility = 'visible'
  override(document, 'visibilityState', { get: () => visibility })

  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
  override(HTMLMediaElement.prototype, 'readyState', { get: () => 4 })
  override(HTMLVideoElement.prototype, 'videoWidth', { get: () => 640 })
  override(HTMLVideoElement.prototype, 'videoHeight', { get: () => 480 })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(640 * 480 * 4), width: 640, height: 480 })),
  })) as unknown as HTMLCanvasElement['getContext'])

  decode.mockReset()
  decode.mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  restores.splice(0).reverse().forEach((restore) => restore())
})

describe('useQrCamera', () => {
  it('asks for the back camera', async () => {
    render(<Harness active onCode={() => {}} />)
    await flush()
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    const video = screen.getByTestId('video') as HTMLVideoElement
    expect(video.muted).toBe(true)
    expect(video.playsInline).toBe(true)
    expect(video.srcObject).toBe(streams[0].stream)
    expect(screen.getByTestId('status')).toHaveTextContent('reading')
  })

  it('does not open the camera while inactive', async () => {
    render(<Harness active={false} onCode={() => {}} />)
    await flush()
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(screen.getByTestId('status')).toHaveTextContent('idle')
  })

  it('hands a decoded code to onCode', async () => {
    const onCode = vi.fn()
    render(<Harness active onCode={onCode} />)
    await flush()
    runFrames()
    expect(onCode).not.toHaveBeenCalled()
    decode.mockReturnValue({ data: 'https://qc.wolthers.com/cupping?lot=x' } as ReturnType<typeof jsQR>)
    runFrames()
    expect(onCode).toHaveBeenCalledWith('https://qc.wolthers.com/cupping?lot=x')
    expect(decode).toHaveBeenLastCalledWith(expect.any(Uint8ClampedArray), 640, 480, { inversionAttempts: 'dontInvert' })
  })

  it('stops every track when closed and on unmount', async () => {
    const { rerender, unmount } = render(<Harness active onCode={() => {}} />)
    await flush()
    rerender(<Harness active={false} onCode={() => {}} />)
    expect(streams[0].track.stop).toHaveBeenCalled()
    expect(frames.size).toBe(0)
    expect(screen.getByTestId('status')).toHaveTextContent('idle')

    rerender(<Harness active onCode={() => {}} />)
    await flush()
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    unmount()
    expect(streams[1].track.stop).toHaveBeenCalled()
    expect(frames.size).toBe(0)
  })

  it('a camera that opens after close is stopped at once', async () => {
    let grant: (s: MediaStream) => void = () => {}
    getUserMedia.mockImplementationOnce(() => new Promise<MediaStream>((resolve) => { grant = resolve }))
    const { rerender } = render(<Harness active onCode={() => {}} />)
    rerender(<Harness active={false} onCode={() => {}} />)
    const late = fakeStream()
    await act(async () => { grant(late.stream) })
    expect(late.track.stop).toHaveBeenCalled()
    expect(frames.size).toBe(0)
    expect(screen.getByTestId('status')).toHaveTextContent('idle')
  })

  it('stops on page hide and starts again on show while open', async () => {
    const { rerender } = render(<Harness active onCode={() => {}} />)
    await flush()
    act(() => setVisibility('hidden'))
    expect(streams[0].track.stop).toHaveBeenCalled()
    expect(frames.size).toBe(0)

    act(() => setVisibility('visible'))
    await flush()
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(streams[1].track.stop).not.toHaveBeenCalled()
    expect(screen.getByTestId('status')).toHaveTextContent('reading')

    // Closed: a later show leaves the camera off.
    rerender(<Harness active={false} onCode={() => {}} />)
    act(() => setVisibility('hidden'))
    act(() => setVisibility('visible'))
    await flush()
    expect(getUserMedia).toHaveBeenCalledTimes(2)
    expect(streams[1].track.stop).toHaveBeenCalled()
  })

  it('does not open the camera while the page is hidden', async () => {
    visibility = 'hidden'
    render(<Harness active onCode={() => {}} />)
    await flush()
    expect(getUserMedia).not.toHaveBeenCalled()
    act(() => setVisibility('visible'))
    await flush()
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('denied when the camera is refused', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'))
    render(<Harness active onCode={() => {}} />)
    await flush()
    expect(screen.getByTestId('status')).toHaveTextContent('denied')
  })

  it('unavailable without a camera', async () => {
    override(navigator, 'mediaDevices', { value: undefined })
    render(<Harness active onCode={() => {}} />)
    await flush()
    expect(screen.getByTestId('status')).toHaveTextContent('unavailable')

    cleanup()
    override(navigator, 'mediaDevices', { value: { getUserMedia } })
    getUserMedia.mockRejectedValueOnce(new DOMException('No camera', 'NotFoundError'))
    render(<Harness active onCode={() => {}} />)
    await flush()
    expect(screen.getByTestId('status')).toHaveTextContent('unavailable')
  })
})
