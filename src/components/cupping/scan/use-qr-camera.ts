'use client'

import jsQR from 'jsqr'
import { useEffect, useRef, useState, type RefObject } from 'react'

export type CameraStatus = 'idle' | 'starting' | 'reading' | 'denied' | 'unavailable'

/**
 * The back camera, read for QR codes frame by frame while `active` and the
 * page is visible. Every track stops when it goes inactive, when the page is
 * hidden (phone locked, app switched) and on unmount; the camera opens again
 * when the page shows while still active. A camera granted after it was
 * stopped is closed at once.
 */
export function useQrCamera({ active, onCode }: { active: boolean; onCode: (text: string) => void }): {
  videoRef: RefObject<HTMLVideoElement | null>
  status: CameraStatus
} {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [status, setStatus] = useState<CameraStatus>('idle')
  const onCodeRef = useRef(onCode)

  useEffect(() => {
    onCodeRef.current = onCode
  })

  useEffect(() => {
    if (!active) {
      setStatus('idle')
      return
    }

    let stream: MediaStream | null = null
    let frame = 0
    /** Bumped by every start and stop: a start that finds it changed gave up. */
    let attempt = 0
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    const stop = () => {
      attempt++
      cancelAnimationFrame(frame)
      frame = 0
      stream?.getTracks().forEach((track) => track.stop())
      stream = null
      if (videoRef.current) videoRef.current.srcObject = null
    }

    const tick = () => {
      const video = videoRef.current
      const w = video?.videoWidth ?? 0
      const h = video?.videoHeight ?? 0
      // readyState 2 = HAVE_CURRENT_DATA: a frame is there to draw.
      if (video && ctx && video.readyState >= 2 && w > 0 && h > 0) {
        if (canvas.width !== w) canvas.width = w
        if (canvas.height !== h) canvas.height = h
        ctx.drawImage(video, 0, 0, w, h)
        const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })
        if (code?.data) onCodeRef.current(code.data)
      }
      frame = requestAnimationFrame(tick)
    }

    const start = async () => {
      if (stream || document.visibilityState === 'hidden') return
      const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices
      if (!devices?.getUserMedia) {
        setStatus('unavailable')
        return
      }
      const mine = ++attempt
      setStatus('starting')
      try {
        const granted = await devices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (mine !== attempt) {
          granted.getTracks().forEach((track) => track.stop())
          return
        }
        stream = granted
        const video = videoRef.current
        if (video) {
          // iPhone Safari plays a camera inline only when muted and playsinline.
          video.muted = true
          video.playsInline = true
          video.srcObject = granted
          video.play()?.catch(() => {})
        }
        setStatus('reading')
        frame = requestAnimationFrame(tick)
      } catch (err) {
        if (mine !== attempt) return
        const name = (err as { name?: string } | null)?.name
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable')
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stop()
        setStatus('idle')
      } else {
        void start()
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    void start()
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stop()
    }
  }, [active])

  return { videoRef, status }
}
