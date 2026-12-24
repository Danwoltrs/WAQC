import { describe, expect, it } from 'vitest'
import { buildRequestEmail, buildRequestSubject, type EmailContractLine, type RequestEmailInput } from './email'

const line = (contract: string, over: Partial<EmailContractLine> = {}): EmailContractLine => ({
  contract, sellerRef: null, buyerRef: null, quality: null, bags: null, vessel: null, etd: null, ...over,
})
const base = (over: Partial<RequestEmailInput> = {}): RequestEmailInput => ({
  kind: 'stuffing', nth: 1, lang: 'en', shipperName: 'Mitsui', clientName: 'Ahold', greeting: 'Mitsui team',
  lines: [line('42977/26')], today: '2026-12-21', lab: null, signatureHtml: null, ...over,
})

describe('buildRequestSubject', () => {
  it('stuffing, single contract', () => {
    expect(buildRequestSubject({ kind: 'stuffing', nth: 1, shipperName: 'Mitsui', clientName: 'Ahold', lines: [line('42977/26')] }))
      .toBe('Stuffing date / Mitsui for Ahold / Contract no. 42977/26')
  })
  it('prefixes URGENT from the 3rd request', () => {
    expect(buildRequestSubject({ kind: 'stuffing', nth: 3, shipperName: 'Mitsui', clientName: 'Ahold', lines: [line('42977/26')] }))
      .toBe('URGENT – 3rd request – Stuffing date / Mitsui for Ahold / Contract no. 42977/26')
  })
  it('send_ss with several contracts', () => {
    expect(buildRequestSubject({ kind: 'send_ss', nth: 1, shipperName: 'Eisa', clientName: 'Ahold', lines: [line('43163/26'), line('43254/26')] }))
      .toBe('Shipment sample / Eisa for Ahold / Contract nos. 43163/26, 43254/26')
  })
  it('lists a contract once when two legs share it', () => {
    expect(buildRequestSubject({ kind: 'stuffing', nth: 1, shipperName: 'A', clientName: 'B', lines: [line('1/26'), line('1/26')] }))
      .toBe('Stuffing date / A for B / Contract no. 1/26')
  })
})

describe('buildRequestEmail', () => {
  it('opens the 3rd request with the URGENT line', () => {
    const { text, html } = buildRequestEmail(base({ nth: 3 }))
    expect(text.startsWith('URGENT – this is our 3rd request.\n\nDear Mitsui team,')).toBe(true)
    expect(html).toContain('URGENT – this is our 3rd request.')
    expect(buildRequestEmail(base({ nth: 2 })).text).not.toContain('URGENT')
  })
  it('greets all', () => {
    expect(buildRequestEmail(base({ greeting: 'all' })).text).toContain('Dear all,')
  })
  it('leaves out Vessel and ETD columns when no line has them', () => {
    const { text, html } = buildRequestEmail(base())
    expect(text).not.toContain('Vessel')
    expect(html).not.toContain('ETD')
    expect(text).not.toMatch(/null|undefined/)
  })
  it('shows Vessel and ETD, bags as integer, dd/mm', () => {
    const { text } = buildRequestEmail(base({ lines: [line('1/26', { bags: 1080, vessel: 'Maersk Lins', etd: '2027-01-08' })] }))
    expect(text).toContain('Vessel | ETD')
    expect(text).toContain('1/26 |  |  |  | 1080 | Maersk Lins | 08/01')
  })
  it('mentions the first vessel when an ETD is within 21 days', () => {
    const { text } = buildRequestEmail(base({ lines: [line('1/26', { etd: '2027-01-08' }), line('2/26', { etd: '2027-03-01' })] }))
    expect(text).toContain('The first vessel leaves on 08/01.')
  })
  it('does not mention a far or past ETD', () => {
    expect(buildRequestEmail(base({ lines: [line('1/26', { etd: '2027-03-01' })] })).text).not.toContain('first vessel')
    expect(buildRequestEmail(base({ lines: [line('1/26', { etd: '2026-12-01' })] })).text).not.toContain('first vessel')
  })
  it('send_ss prints the lab address and the tracking ask', () => {
    const { text, html } = buildRequestEmail(base({ kind: 'send_ss', lab: { name: 'W&A Santos', addressLines: ['Rua X 1', 'Santos, SP'] } }))
    expect(text).toContain('Please send one shipment sample (SS) of each container of the contract below to our lab:')
    expect(text).toContain('W&A Santos\nRua X 1\nSantos, SP')
    expect(text).toContain('Please reply with the courier and tracking number once sent.')
    expect(html).toContain('W&amp;A Santos<br/>Rua X 1')
  })
  it('draws the table rules in a solid colour Outlook keeps, never rgba', () => {
    const { html } = buildRequestEmail(base({ lines: [line('42977/26'), line('43163/26')] }))
    expect(html).toContain('border-bottom:1px solid #e5e5e5')
    expect(html).not.toMatch(/rgba\(/)
  })
  it('escapes HTML in every value', () => {
    const { html } = buildRequestEmail(base({ lines: [line('<i>1</i>', { quality: '<b>x</b>', sellerRef: '"a"', buyerRef: "o'b", vessel: '<s>', etd: null })] }))
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('&lt;i&gt;1&lt;/i&gt;')
    expect(html).not.toContain('<b>x')
  })
  it('appends the signature html as given, else a sign-off', () => {
    const withSig = buildRequestEmail(base({ signatureHtml: '<div>SIG</div>' }))
    expect(withSig.html).toContain('<div>SIG</div>')
    expect(withSig.text).not.toContain('Best regards')
    expect(buildRequestEmail(base()).text).toContain('Best regards')
  })
  it('writes Portuguese when lang is pt, subject stays English', () => {
    const en = buildRequestEmail(base({ nth: 3 }))
    const pt = buildRequestEmail(base({ nth: 3, lang: 'pt' }))
    expect(pt.text).not.toBe(en.text)
    expect(pt.text).toContain('URGENTE')
    expect(pt.text).toContain('Prezado(a) Mitsui team,')
    expect(pt.text).toContain('Contrato | Ref. vendedor')
    expect(pt.text).toContain('42977/26')
    expect(pt.subject).toBe(en.subject)
  })
})
