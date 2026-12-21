import { beforeEach, describe, expect, it, vi } from 'vitest'

const rendered: any[] = []
const photos = vi.fn()

vi.mock('@react-pdf/renderer', () => ({
  renderToBuffer: vi.fn(async (el: unknown) => {
    rendered.push(el)
    return Buffer.from('pdf')
  }),
  StyleSheet: { create: (s: unknown) => s },
  Document: 'Document', Page: 'Page', View: 'View', Text: 'Text', Image: 'Image', Svg: 'Svg', Path: 'Path', Circle: 'Circle',
}))
vi.mock('@/components/pdf/calibration-report-fonts', () => ({
  registerReportFonts: () => undefined,
  reportFontFamily: () => ['Helvetica'],
}))
vi.mock('./server', () => ({ db: () => ({ stub: true }) }))
vi.mock('./label-photos', () => ({ labelPhotoDataUris: (...a: unknown[]) => photos(...a) }))

import { renderReportPdf } from './report-pdf'

const report: any = { session: { id: 'sess-1', title: 'T' }, people: [], lots: [] }

describe('renderReportPdf label photos', () => {
  beforeEach(() => {
    rendered.length = 0
    photos.mockReset()
  })

  it('passes the photos to the document when lots are shown', async () => {
    photos.mockResolvedValue({ s1: ['data:image/jpeg;base64,AA'] })
    await renderReportPdf(report, { locale: 'en', showNames: false, showLots: true })
    expect(photos).toHaveBeenCalledWith({ stub: true }, 'sess-1')
    expect(rendered[0].props.labelPhotos).toEqual({ s1: ['data:image/jpeg;base64,AA'] })
  })

  it('does not fetch photos when lots are hidden', async () => {
    await renderReportPdf(report, { locale: 'en', showNames: false, showLots: false })
    expect(photos).not.toHaveBeenCalled()
    expect(rendered[0].props.labelPhotos).toEqual({})
  })
})
