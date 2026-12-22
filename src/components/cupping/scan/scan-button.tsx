'use client'

import { ScanQrCode } from 'lucide-react'

/** Opens the card reader; sits on the lot title line. */
export function ScanButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Scan a card"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[0.5px] border-border bg-background text-foreground hover:bg-muted/50"
    >
      <ScanQrCode aria-hidden className="h-5 w-5" />
    </button>
  )
}
