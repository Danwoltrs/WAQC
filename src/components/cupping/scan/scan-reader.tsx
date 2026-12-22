'use client'

import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import { findCvaSession as lookUpCvaSession } from '@/lib/cupping/lot-lookup'
import { routeScan, type ScanLot } from './route-scan'
import { useQrCamera, type CameraStatus } from './use-qr-camera'

/** After acting on a code, the same code is ignored this long: the card is still in view. */
export const SCAN_COOLDOWN_MS = 2000

const TEXT = {
  prompt: "Point at a card's QR",
  notCard: 'Not a cupping card',
  failed: 'Could not check this lot. Try again.',
  missingTitle: "This lot isn't in your cupping list.",
  missingDescription: 'It may be finished, or not assigned to you.',
}

const CAMERA_TEXT: Partial<Record<CameraStatus, string>> = {
  denied: "Allow the camera for this site in your phone's settings.",
  unavailable: 'Could not start the camera.',
}

export interface ScanReaderProps {
  open: boolean
  onClose: () => void
  /** The lots on this screen: a card for one of them switches to its tab. */
  here: ScanLot[]
  onHere: (lotId: string) => void
  /** A lot on another screen: the page navigates there. */
  onGo: (href: string) => void
  /** The specialty screen only: the cupper's commodity queue. */
  queueIds?: () => Promise<string[]>
  findCvaSession?: (lotId: string) => Promise<string | null>
}

/**
 * The card reader: a camera panel on the lower third of the phone. A card
 * for a lot on this screen switches to it; one elsewhere goes there; anything
 * else says so and keeps reading. While a lookup is out every read is
 * ignored, so a second card in view never acts. Only reads.
 */
export function ScanReader(props: ScanReaderProps) {
  const { open, onClose } = props
  const { toast } = useToast()
  const [message, setMessage] = useState<string | null>(null)
  /** The latest props, so a parent re-render never cancels a lookup that is out. */
  const latest = useRef(props)
  const busy = useRef(false)
  const last = useRef<{ code: string; at: number } | null>(null)
  /** Bumped on every open and close: a lookup from an earlier opening is dropped. */
  const opening = useRef(0)

  useEffect(() => {
    latest.current = props
  })

  useEffect(() => {
    opening.current++
    busy.current = false
    last.current = null
    setMessage(null)
  }, [open])

  const onCode = useCallback(
    async (code: string) => {
      if (busy.current) return
      const prev = last.current
      if (prev && prev.code === code && Date.now() - prev.at < SCAN_COOLDOWN_MS) return
      busy.current = true
      const mine = opening.current
      const p = latest.current
      const result = await routeScan(code, {
        here: p.here,
        queueIds: p.queueIds,
        findCvaSession: p.findCvaSession ?? lookUpCvaSession,
      })
      if (mine !== opening.current) return
      last.current = { code, at: Date.now() }

      // A switch or a go keeps `busy` set: the close renders a task or more
      // later and frames still arrive until then. The next opening clears it.
      const now = latest.current
      switch (result.kind) {
        case 'not-card':
          busy.current = false
          setMessage(TEXT.notCard)
          return
        case 'failed':
          busy.current = false
          setMessage(TEXT.failed)
          return
        case 'missing':
          busy.current = false
          setMessage(null)
          toast({ title: TEXT.missingTitle, description: TEXT.missingDescription })
          return
        case 'here':
          navigator.vibrate?.(60)
          toast({ title: result.lot.label })
          now.onHere(result.lot.id)
          now.onClose()
          return
        case 'go':
          navigator.vibrate?.(60)
          now.onGo(result.href)
          now.onClose()
          return
      }
    },
    [toast],
  )

  const { videoRef, status } = useQrCamera({ active: open, onCode })

  if (!open) return null
  const line = CAMERA_TEXT[status] ?? message

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Scan a card"
      className="fixed inset-x-0 bottom-0 z-50 h-[33dvh] overflow-hidden border-t-[0.5px] border-border bg-black text-white"
    >
      <video ref={videoRef} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      <button
        type="button"
        onClick={onClose}
        aria-label="Close scanner"
        className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white"
      >
        <X aria-hidden className="h-5 w-5" />
      </button>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-8">
        <p className="text-[14px] font-medium">{TEXT.prompt}</p>
        <p role="status" aria-live="polite" className="min-h-[16px] text-[12px] text-white/80">
          {line}
        </p>
      </div>
    </div>
  )
}
