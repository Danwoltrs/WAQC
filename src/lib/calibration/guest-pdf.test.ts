import { beforeEach, describe, expect, it, vi } from 'vitest'

const pdf = vi.fn()
const load = vi.fn()
vi.mock('./report-pdf', () => ({ reportPdfResponse: (...a: unknown[]) => pdf(...a) }))
vi.mock('./server', () => ({
  loadReport: (...a: unknown[]) => load(...a),
  sanitizeLocale: (v: unknown, fallback = 'en') => (['en', 'pt', 'zh', 'ja'].includes(v as string) ? v : fallback),
}))

import { guestReportPdf } from './guest-pdf'

const report: any = {
  session: { id: 's' },
  people: [{ id: 'p1', name: 'Ann' }],
  lots: [{ notes: [{ name: 'Ann', participant_id: 'p1' }], cooled: [], descriptors: [], attributes: [] }],
  ranking_notes: [],
}
const session: any = { id: 's', share_results: false, default_locale: 'pt' }

describe('guestReportPdf', () => {
  beforeEach(() => {
    pdf.mockReset().mockResolvedValue('resp')
    load.mockReset().mockResolvedValue(report)
  })

  it('serves the guest copy in the session language with no names', async () => {
    expect(await guestReportPdf({} as any, session, null)).toBe('resp')
    const [sent, opts] = pdf.mock.calls[0]
    expect(opts).toEqual({ locale: 'pt', showNames: false, showLots: true })
    expect(sent.people.every((p: any) => p.name === '')).toBe(true)
  })

  it('takes the asked language', async () => {
    await guestReportPdf({} as any, session, 'ja')
    expect(pdf.mock.calls[0][1].locale).toBe('ja')
  })
})
