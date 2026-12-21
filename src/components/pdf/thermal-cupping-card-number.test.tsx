// @vitest-environment node
import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { renderToStream } from '@react-pdf/renderer'
import { ThermalCuppingCardA4Document } from './thermal-cupping-card-a4'
import { ThermalCuppingCardDocument, type ThermalCuppingCardData } from './thermal-cupping-card'

/** 1x1 transparent PNG — an Image slot needs a real source. */
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

function card(extra: Partial<ThermalCuppingCardData>): ThermalCuppingCardData {
  return {
    sample_id: 's1',
    sample_number: 'EXP-7',
    tracking_number: '',
    sample_type: 'pss',
    print_date: '30 AUG 2026',
    quality_name: 'Specialty 86+',
    buyer_name: 'Blaser Trading',
    exporter_name: 'Cocatrel',
    lab_name: 'Santos',
    template_name: 'Commodity',
    template_scale_info: '1-9',
    attributes: ['Frag', 'Arom', 'Body'],
    num_cuppers: 3,
    cuppers: ['Anderson', 'Bia', 'Maria'],
    qr_code: PIXEL,
    ...extra,
  }
}

async function render(doc: React.ReactElement<any>): Promise<string> {
  const stream = await renderToStream(doc)
  const chunks: Buffer[] = []
  for await (const chunk of stream as AsyncIterable<Buffer | string>) {
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('latin1')
}

/** react-pdf primitives are plain element types, so the same tree renders as markup to read text nodes. */
function markup(doc: React.ReactElement<any>): string {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    return renderToStaticMarkup(doc)
  } finally {
    quiet.mockRestore()
  }
}

const common = { show_quality: true, show_buyer: true, show_supplier: true, show_exporter: true }

describe('lab cupping card: lot number in the middle of the QR', () => {
  it('prints the lot number on the thermal card', () => {
    expect(markup(<ThermalCuppingCardDocument cards={[card({ lot_number: 7 })]} {...common} />)).toMatch(/>7</)
  })
  it('prints the lot number on the A4 card', () => {
    expect(markup(<ThermalCuppingCardA4Document cards={[card({ lot_number: 12 })]} {...common} />)).toMatch(/>12</)
  })
  it('prints no number when the card has none', () => {
    expect(markup(<ThermalCuppingCardDocument cards={[card({})]} {...common} />)).not.toMatch(/>7</)
    expect(markup(<ThermalCuppingCardA4Document cards={[card({})]} {...common} />)).not.toMatch(/>12</)
  })
  it('renders a three-digit number', async () => {
    const pdf = await render(<ThermalCuppingCardDocument cards={[card({ lot_number: 104 })]} {...common} />)
    expect(pdf.startsWith('%PDF')).toBe(true)
    expect(markup(<ThermalCuppingCardDocument cards={[card({ lot_number: 104 })]} {...common} />)).toMatch(/>104</)
  })
})
