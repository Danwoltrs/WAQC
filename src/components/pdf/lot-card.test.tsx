// @vitest-environment node
import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { renderToStream } from '@react-pdf/renderer'
import { CONTRACT_LINES, contractLines, LotCardA4Document, LotCardThermalDocument, LOT_CARDS_PER_A4 } from './lot-card'
import type { ThermalCuppingCardData } from './thermal-cupping-card'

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

async function pageCount(doc: React.ReactElement<any>): Promise<number> {
  const stream = await renderToStream(doc)
  const chunks: Buffer[] = []
  for await (const chunk of stream as AsyncIterable<Buffer | string>) {
    chunks.push(Buffer.from(chunk))
  }
  const pdf = Buffer.concat(chunks).toString('latin1')
  expect(pdf.startsWith('%PDF')).toBe(true)
  return (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length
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
const many = (n: number) => Array.from({ length: n }, (_, i) => card({ sample_id: `s${i}`, lot_number: i + 1 }))

describe('slim lot card', () => {
  it('one A6 page per lot', async () => {
    expect(await pageCount(<LotCardThermalDocument cards={many(3)} {...common} />)).toBe(3)
  })
  it('A4 holds LOT_CARDS_PER_A4 lots per page', async () => {
    expect(LOT_CARDS_PER_A4).toBeGreaterThanOrEqual(12)
    expect(await pageCount(<LotCardA4Document cards={many(LOT_CARDS_PER_A4)} {...common} />)).toBe(1)
    expect(await pageCount(<LotCardA4Document cards={many(LOT_CARDS_PER_A4 + 1)} {...common} />)).toBe(2)
  })
  it('draws the lot number in the QR, three digits too', async () => {
    for (const n of [7, 104]) {
      const doc = <LotCardThermalDocument cards={[card({ lot_number: n })]} {...common} />
      expect(markup(doc)).toMatch(new RegExp(`>${n}<`))
      expect(await pageCount(doc)).toBe(1)
      expect(markup(<LotCardA4Document cards={[card({ lot_number: n })]} {...common} />)).toMatch(new RegExp(`>${n}<`))
    }
  })
  it('SCA CVA on a specialty card only', () => {
    expect(markup(<LotCardThermalDocument cards={[card({ is_cva: true })]} {...common} />)).toContain('SCA CVA')
    expect(markup(<LotCardA4Document cards={[card({ is_cva: true })]} {...common} />)).toContain('SCA CVA')
    expect(markup(<LotCardThermalDocument cards={[card({})]} {...common} />)).not.toContain('SCA CVA')
    expect(markup(<LotCardA4Document cards={[card({})]} {...common} />)).not.toContain('SCA CVA')
  })
  it('no score grid: no attribute or cupper names', () => {
    for (const doc of [
      <LotCardThermalDocument key="thermal" cards={[card({})]} {...common} />,
      <LotCardA4Document key="a4" cards={[card({})]} {...common} />,
    ]) {
      const html = markup(doc)
      expect(html).not.toContain('Frag')
      expect(html).not.toContain('Anderson')
      expect(html).not.toContain('Cupper')
    }
  })
  it('never prints the SAN number', () => {
    const c = card({ tracking_number: 'SAN-01234/26' })
    expect(markup(<LotCardThermalDocument cards={[c]} {...common} />)).not.toContain('SAN-01234')
    expect(markup(<LotCardA4Document cards={[c]} {...common} />)).not.toContain('SAN-01234')
  })
  it('hides the buyer when show_buyer is off', () => {
    const off = { ...common, show_buyer: false }
    expect(markup(<LotCardThermalDocument cards={[card({})]} {...common} />)).toContain('Blaser Trading')
    expect(markup(<LotCardThermalDocument cards={[card({})]} {...off} />)).not.toContain('Blaser Trading')
    expect(markup(<LotCardA4Document cards={[card({})]} {...off} />)).not.toContain('Blaser Trading')
  })
  it('keeps 200-character names on one page per sheet and per label', async () => {
    const long = 'Cooperativa Regional de Cafeicultores '.repeat(6).slice(0, 200)
    const c = (i: number) =>
      card({
        sample_id: `s${i}`,
        lot_number: i + 1,
        is_cva: i % 3 === 0,
        buyer_name: long,
        exporter_name: long,
        quality_name: long,
        exporter_sample_number: long,
        wolthers_contract_nr: long,
        sibling_contract_nrs: [long, long],
      })
    const cards = Array.from({ length: LOT_CARDS_PER_A4 }, (_, i) => c(i))
    expect(await pageCount(<LotCardA4Document cards={cards} {...common} />)).toBe(1)
    expect(await pageCount(<LotCardThermalDocument cards={cards.slice(0, 3)} {...common} />)).toBe(3)
  })

  // The contract block is clamped to maxLines (react-pdf drops the lines past
  // it). It was 2, so a lot on three contracts lost its third on the slim card
  // while the full card printed all three.
  describe('a lot on several contracts', () => {
    const on = (n: number) =>
      card({
        wolthers_contract_nr: '41922/26',
        sibling_contract_nrs: ['41923/26', '41950/26', '41951/26', '41960/26'].slice(0, n - 1),
      })

    it('lists all three contracts, on A6 and on A4, within the block', () => {
      expect(CONTRACT_LINES).toBeGreaterThanOrEqual(3)
      expect(contractLines(on(3))).toEqual(['41922/26', '41923/26', '41950/26'])
      for (const doc of [
        <LotCardThermalDocument key="a6" cards={[on(3)]} {...common} />,
        <LotCardA4Document key="a4" cards={[on(3)]} {...common} />,
      ]) {
        const html = markup(doc)
        for (const nr of ['41922/26', '41923/26', '41950/26']) expect(html).toContain(nr)
      }
    })

    it('sums four or more up, like the full card', () => {
      expect(contractLines(on(5))).toEqual(['5 contracts:', '41922/26 - 41960/26'])
    })

    it('never sends more lines than the block shows, for any count', () => {
      for (let n = 1; n <= 5; n++) expect(contractLines(on(n)).length).toBeLessThanOrEqual(CONTRACT_LINES)
    })
  })
})
