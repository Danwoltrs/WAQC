'use client'

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The filename the server suggested, plain ASCII form: some browsers drop a
 * download name with accents or CJK in it and save the file as "download".
 */
function suggestedName(header: string | null): string | null {
  return header ? /filename="([^"]+)"/i.exec(header)?.[1] ?? null : null
}

/**
 * Fetch a PDF the server renders and hand it to the phone or laptop as a
 * download. A fetch rather than a link, so a guest's seat token can ride in
 * the Authorization header.
 */
export async function downloadPdf(url: string, opts: { token?: string | null; fallbackName: string }): Promise<void> {
  const headers = new Headers()
  if (opts.token) headers.set('Authorization', `Bearer ${opts.token}`)
  const res = await fetch(url, { headers, credentials: 'same-origin', cache: 'no-store' })
  if (!res.ok) throw new Error(`Report download failed (${res.status})`)
  const blob = await res.blob()
  const href = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = href
  a.download = suggestedName(res.headers.get('Content-Disposition')) ?? opts.fallbackName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(href), 60_000)
}

/** A full-width button for the guest results: the report in the reader's language. */
export function DownloadReportButton({ url, token, label, busyLabel, errorLabel, fallbackName, className }: {
  url: string
  /** Read at the tap, so a seat joined after render still counts. */
  token?: () => string | null
  label: string
  busyLabel: string
  errorLabel: string
  fallbackName: string
  className?: string
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div className={className}>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setFailed(false)
          try {
            await downloadPdf(url, { token: token?.(), fallbackName })
          } catch {
            setFailed(true)
          } finally {
            setBusy(false)
          }
        }}
        className={cn(
          'flex h-11 w-full items-center justify-center gap-2 rounded-full border-[0.5px] border-border text-[14px] font-medium',
          busy ? 'text-muted-foreground' : 'hover:bg-muted',
        )}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        {busy ? busyLabel : label}
      </button>
      {failed && <p className="mt-1.5 text-center text-[12px] text-destructive">{errorLabel}</p>}
    </div>
  )
}
