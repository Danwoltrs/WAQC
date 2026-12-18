'use client'

import { useEffect, useState } from 'react'
import { pdf } from '@react-pdf/renderer'
import QRCode from 'qrcode'
import { PrintPreviewDialog } from '@/components/print/print-preview-dialog'
import { Segmented } from '@/components/ui/segmented'
import { CalibrationCardsDocument, type CalibrationCardData } from '@/components/pdf/calibration-sample-cards'
import { farmBesideName, formatAltitude } from '@/lib/calibration/lot-facts'
import type { CalibrationSample, CalibrationSession } from '@/lib/calibration/types'
import { guestUrl } from './api'

// Large enough to scan off a cut card across a cupping table; H so a coffee ring does not kill it.
const QR_OPTIONS = { width: 300, margin: 1, errorCorrectionLevel: 'H' as const }

/** A lot's details for its card, the ones that matter most first: the last drop when the card is full. */
function cardFacts(smp: CalibrationSample): [string, string][] {
  const facts: [string, string | null][] = [
    ['Origin', [smp.origin, smp.region].filter(Boolean).join(', ') || null],
    ['Altitude', formatAltitude('en', smp.altitude)],
    ['Variety', smp.variety],
    ['Process', smp.process],
    ['Crop', smp.crop_year],
    ['Screen', smp.screen],
    ['Exporter', smp.exporter],
    ['Reference', smp.reference],
  ]
  return facts.filter((f): f is [string, string] => !!f[1])
}

/** The farm (when the lot is not named after it) and the producer. */
const grower = (smp: CalibrationSample) => [farmBesideName(smp), smp.producer].filter(Boolean).join(' · ') || null

/** Preview and print the QR cards of every lot, with details or blind. */
export function CardsDialog({ open, onOpenChange, session, samples }: { open: boolean; onOpenChange: (o: boolean) => void; session: CalibrationSession; samples: CalibrationSample[] }) {
  const [blind, setBlind] = useState(session.blind)
  const [copies, setCopies] = useState<'1' | '2' | '3'>('1')
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) setBlind(session.blind)
  }, [open, session.blind])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let created: string | null = null
    setLoading(true)
    setError(null)
    setUrl(null)
    ;(async () => {
      try {
        const cards: CalibrationCardData[] = []
        for (const smp of samples) {
          const qr = await QRCode.toDataURL(guestUrl(session.code, smp.position), QR_OPTIONS)
          const card: CalibrationCardData = blind
            ? { position: smp.position, qr, name: null, quality: null, grower: null, facts: [] }
            : { position: smp.position, qr, name: smp.name, quality: smp.quality || null, grower: grower(smp), facts: cardFacts(smp) }
          for (let n = 0; n < Number(copies); n++) cards.push(card)
        }
        const date = new Date(`${session.session_date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
        const blob = await pdf(<CalibrationCardsDocument title={session.title} date={date} blind={blind} cards={cards} />).toBlob()
        if (cancelled) return
        created = URL.createObjectURL(blob)
        setUrl(created)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not build the cards')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [open, blind, copies, samples, session.code, session.title, session.session_date])

  const count = samples.length * Number(copies)
  return (
    <PrintPreviewDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Sample cards"
      subtitle={`${count} card${count === 1 ? '' : 's'}, 8 per A4 page. Any card's QR opens the whole session on that lot.`}
      pdfUrl={url}
      loading={loading}
      error={error}
      saveFileName={`calibration-cards-${session.code}.pdf`}
      headerExtra={
        <div className="flex items-center gap-2">
          <Segmented
            size="sm"
            aria-label="Card content"
            value={blind ? 'blind' : 'info'}
            onValueChange={(v) => setBlind(v === 'blind')}
            options={[{ value: 'info', label: 'With lot info' }, { value: 'blind', label: 'Blind (QR + number)' }]}
          />
          <Segmented
            size="sm"
            aria-label="Copies per lot"
            value={copies}
            onValueChange={setCopies}
            options={[{ value: '1', label: '1 per lot' }, { value: '2', label: '2' }, { value: '3', label: '3' }]}
          />
        </div>
      }
    />
  )
}
