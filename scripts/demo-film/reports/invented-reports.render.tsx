// @vitest-environment node
/**
 * Draws the film's report pages: the real weekly performance report, fed
 * invented figures (invented-data.ts). Writes the PDF and a small index of
 * which page is which to scripts/demo-film/.private/raw/, where
 * capture/scenes/12-reports.mjs picks them up. The assertions are the first
 * guard that nothing real is in it; the leak scan is the second.
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { renderToStream, pdf, Font } from '@react-pdf/renderer'
import layoutDocument from '@react-pdf/layout'
import { PerformanceReport } from '@/components/pdf/reports/performance-report'
import { inventedWeek } from './invented-data'

const OUT = join(process.cwd(), 'scripts/demo-film/.private/raw')

// The real Inter, as in performance-report.page-fit.test.tsx: vitest.setup.ts
// would otherwise serve Noto Sans, and the film must show the report as printed.
const INTER_BY_URL_TAIL: Record<string, string> = {
  VuLyfMZg: 'Inter-400.ttf',
  VuGKYMZg: 'Inter-600.ttf',
  VuFuYMZg: 'Inter-700.ttf',
}

beforeAll(() => {
  const inner = globalThis.fetch.bind(globalThis)
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('fonts.gstatic.com')) {
      const tail = Object.keys(INTER_BY_URL_TAIL).find((t) => url.includes(t))
      if (tail) {
        const buf = readFileSync(join(process.cwd(), 'test/fonts/inter', INTER_BY_URL_TAIL[tail]))
        return new Response(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), {
          status: 200,
          headers: { 'Content-Type': 'font/ttf' },
        })
      }
    }
    return inner(input, init)
  }) as typeof fetch
  mkdirSync(OUT, { recursive: true })
})

async function render(el: React.ReactElement): Promise<Buffer> {
  const stream = await renderToStream(el as any)
  const chunks: Buffer[] = []
  for await (const chunk of stream as AsyncIterable<Buffer | string>) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

/** Laid-out pages of the document, each as the list of its text strings. */
async function pageTexts(el: React.ReactElement): Promise<string[][]> {
  const instance = pdf(el as any)
  const layout: any = await (layoutDocument as any)((instance as any).container.document, Font)
  const texts = (node: any): string[] => {
    if (typeof node?.value === 'string') return [node.value]
    return (node?.children ?? []).flatMap(texts)
  }
  return layout.children.map(texts)
}

const logo = () =>
  `data:image/png;base64,${readFileSync(join(process.cwd(), 'public/images/logos/wolthers-logo-green.png')).toString('base64')}`

describe('the invented weekly report', () => {
  const element = () => React.createElement(PerformanceReport, { data: inventedWeek(), wolthersLogoBase64: logo() })
  let pages: string[][] = []
  let all = ''

  beforeAll(async () => {
    pages = await pageTexts(element())
    all = pages.flat().join('\n')
    writeFileSync(join(OUT, 'report-week.pdf'), await render(element()))
    // 1-based page numbers of the three pages the film shows, all in the
    // Shipment Samples part. A title is several text runs, so pages are matched
    // on their joined text.
    const joined = pages.map((t) => t.join(''))
    // "Pre-Shipment Samples" contains "Shipment Samples": the shipment pages are those without the prefix.
    const shipment = (t: string, rest: string) => t.includes(`Shipment Samples · ${rest}`) && !t.includes('Pre-Shipment Samples · ')
    const first = (test: (t: string) => boolean, from = 0) => joined.findIndex((t, i) => i >= from && test(t)) + 1
    const certificates = first((t) => shipment(t, 'Certificates'))
    writeFileSync(join(OUT, 'report-pages.json'), JSON.stringify({
      pages: pages.length,
      charts: first((t) => shipment(t, '') && !shipment(t, 'Rejected certificates') && !shipment(t, 'Certificates')),
      rejections: first((t) => shipment(t, 'Rejected certificates')),
      certificates,
      rating: first((t) => t.includes('Supplier rating · year to date'), certificates - 1),
    }, null, 2))
  })

  it('names only invented parties', () => {
    expect(all).toContain('Alder & Finch')
    expect(all).toContain('Serra do Vale Exportadora')
    expect(all).toContain('Kestrel Bay Trading')
    for (const real of ['Dunkin', 'Cooxup', 'OFI', 'Volcafe', 'COCATREL', 'Hamburg Coffee', 'Ahold']) {
      expect(all).not.toContain(real)
    }
  })

  it('carries only invented certificate numbers', () => {
    const numbers = all.match(/[A-Z]{2,3}-\d{6}\/\d{2}/g) ?? []
    expect(numbers.length).toBeGreaterThan(20)
    for (const n of numbers) expect(n).toMatch(/-9\d{5}\//)
  })

  it('carries only invented contract numbers', () => {
    for (const n of all.match(/(?<![A-Za-z]-)(?<![\d/])\b\d{5}\/\d{2}\b/g) ?? []) expect(n).toMatch(/^9/)
  })

  it('shows shipper ratings, rejection reasons and the flow', () => {
    expect(all).toContain('Supplier rating · year to date')
    expect(all).toContain('Rejection reasons')
    expect(all).toContain('Rejection reasons per certificate')
    expect(all).toContain('Supply chain flow')
  })

  it('finds the four Shipment Samples pages the film shows', () => {
    const index = JSON.parse(readFileSync(join(OUT, 'report-pages.json'), 'utf8'))
    expect(index.charts).toBeGreaterThan(0)
    expect(index.rejections).toBe(index.charts + 1)
    expect(index.certificates).toBe(index.charts + 2)
    expect(pages[index.charts - 1].join('')).toContain('Rejection reasons')
    expect(pages[index.certificates - 1].join('')).toContain('Supply chain flow')
    // The rating follows the flow: on the same page when it fits, else on the next.
    expect(index.rating).toBeGreaterThanOrEqual(index.certificates)
    expect(index.rating).toBeLessThanOrEqual(index.certificates + 1)
  })

  it('has no sample number anywhere', () => {
    expect(all).not.toMatch(/SAN-\d{4,6}\/\d{2}/)
  })

  it('adds up: the reasons table sums to the rejected certificates', () => {
    const data = inventedWeek()
    for (const b of [data.pss!, data.ss!]) {
      expect(b.rejectionReasons.reduce((n, r) => n + r.count, 0)).toBe(b.totals.rejected)
      expect(b.totals.approved + b.totals.rejected).toBe(b.rows.length)
    }
  })
})
