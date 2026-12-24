import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ssRow } from '@/lib/ss-tracker/__fixtures__/ss-row'
import type { RequestDraft } from '@/lib/ss-tracker/send'
import type { RequestKind, SsRow } from '@/lib/ss-tracker/types'

vi.mock('@/components/providers/auth-provider', () => ({
  useAuth: () => ({ user: { email: 'anderson@wolthers.com' }, profile: { email: 'anderson@wolthers.com' } }),
}))

import { SsAskDialog } from './ss-ask-dialog'

const QC = 'qualitycontrol@wolthers.com'
const HOUSE = 'wolthers@wolthers.com'

const draft = (over: Partial<RequestDraft> = {}): RequestDraft => ({
  shipperId: 'sh1', shipperName: 'Eisa', clientName: 'Ahold', kind: 'stuffing', nth: 1, lang: 'en',
  to: ['ana@eisa.com.br'], cc: [QC, HOUSE], greeting: 'Ana',
  subject: 'Stuffing date / Eisa for Ahold / Contract no. 43163/26',
  html: '<p>Dear Ana,</p><p>Please let us know the stuffing date.</p>', text: 'Dear Ana,',
  noTaggedContacts: false, rowKeys: ['a'],
  ...over,
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const SENT = { ok: true, batchId: 'batch-1', nth: 1 }

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    return body.action === 'preview' ? json(draft({ rowKeys: body.rowKeys })) : json(SENT)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

/** The posted bodies of one action, in order, with the URL each went to. */
const posted = (action: 'preview' | 'send') => fetchMock.mock.calls
  .map(([url, init]) => ({ url: String(url), body: JSON.parse(String(init.body)) }))
  .filter(c => c.body.action === action)

interface Setup { kind?: RequestKind; rowKeys?: string[]; rows?: SsRow[] }
function setup({ kind = 'stuffing', rowKeys = ['a'], rows = [ssRow({ rowKey: 'a' })] }: Setup = {}) {
  const onClose = vi.fn()
  const onSent = vi.fn()
  const user = userEvent.setup()
  render(<SsAskDialog open kind={kind} rowKeys={rowKeys} rows={rows} lab="lab1" onClose={onClose} onSent={onSent} />)
  return { user, onClose, onSent }
}

const dialog = () => screen.getByRole('dialog')
const toGroup = () => screen.getByRole('group', { name: 'To' })
const ccGroup = () => screen.getByRole('group', { name: 'Cc' })
const sendButton = () => screen.getByRole('button', { name: /^Send/ })
/** Waits for the preview to settle: Send is on. */
const ready = () => waitFor(() => expect(sendButton()).toBeEnabled())

describe('SsAskDialog', () => {
  it('previews on open and shows the URGENT chip for a 3rd request', async () => {
    fetchMock.mockImplementationOnce(async () => json(draft({ nth: 3, subject: 'URGENT – 3rd request – Stuffing date' })))
    setup({ rows: [ssRow({ rowKey: 'a', nextNth: { stuffing: 3, send_ss: 1 } })] })
    await ready()

    expect(posted('preview')).toEqual([{
      url: '/api/ss-tracker/requests?lab=lab1',
      body: { action: 'preview', kind: 'stuffing', rowKeys: ['a'] },
    }])
    expect(screen.getByRole('heading', { name: 'Ask Eisa for the stuffing date' })).toBeInTheDocument()
    expect(screen.getByText('3rd request')).toBeInTheDocument()
    expect(screen.getByText('URGENT').className).toContain('bg-red')
    expect(sendButton()).toHaveTextContent('Send 3rd request')

    expect(toGroup()).toHaveTextContent('ana@eisa.com.br')
    // Head office is a fixed line, never a chip that can be removed.
    expect(within(ccGroup()).getByRole('button', { name: `Remove ${QC}` })).toBeInTheDocument()
    expect(within(ccGroup()).queryByRole('button', { name: `Remove ${HOUSE}` })).toBeNull()
    expect(ccGroup()).toHaveTextContent(`${HOUSE} · always`)
    expect(screen.getByLabelText('Subject')).toHaveValue('URGENT – 3rd request – Stuffing date')
    expect(screen.getByRole('radio', { name: 'EN' })).toHaveAttribute('data-state', 'on')

    const frame = screen.getByTitle('Email preview')
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.getAttribute('srcdoc')).toContain('Please let us know the stuffing date.')
    expect(screen.queryByText(/has no contact ticked/)).toBeNull()
    expect(dialog()).not.toHaveTextContent(/SAN-\d/)
  })

  it('titles a send-the-SS request and lists the rows it covers', async () => {
    setup({ kind: 'send_ss', rows: [ssRow({ rowKey: 'a', contractLabel: '42977/26', clientRef: 'IR0008750-1' })] })
    await ready()
    expect(screen.getByRole('heading', { name: 'Ask Eisa to send the SS' })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Contracts in this request' })).getAllByRole('listitem')
      .map(li => li.textContent)).toEqual(['42977/26 · IR0008750-1'])
    expect(posted('preview')[0].body.kind).toBe('send_ss')
  })

  it('says on a row line when logistics asked the shipper about that leg lately', async () => {
    const rows = [
      ssRow({ rowKey: 'a', contractLabel: '43163/26', clientRef: 'IR1', logisticsAskedOn: '2026-12-19T12:00:00Z' }),
      ssRow({ rowKey: 'b', contractLabel: '43170/26', clientRef: null, logisticsAskedOn: '2026-12-20T01:30:00Z' }),
      ssRow({ rowKey: 'c', contractLabel: '43171/26', clientRef: 'IR3' }),
    ]
    setup({ rowKeys: ['a', 'b', 'c'], rows })
    await ready()
    expect(within(screen.getByRole('list', { name: 'Contracts in this request' })).getAllByRole('listitem')
      .map(li => li.textContent)).toEqual([
      '43163/26 · IR1 · logistics asked 19/12',
      '43170/26 · logistics asked 19/12', // 01:30 UTC on 20 Dec is 19 Dec in Brazil
      '43171/26 · IR3',
    ])
  })

  it('disables Send while To is empty and shows the amber note', async () => {
    fetchMock.mockImplementationOnce(async () => json(draft({ to: [], noTaggedContacts: true, greeting: 'all' })))
    const { user } = setup()
    const note = await screen.findByText(
      'Eisa has no contact ticked for QC certificates or shipping documents. Add an address, or tick a contact in sys.',
    )
    expect(note.className).toContain('amber')
    expect(within(toGroup()).queryAllByRole('button', { name: /^Remove/ })).toHaveLength(0)
    expect(sendButton()).toBeDisabled()

    // An address that is not one keeps Send off; a good one turns it on once the preview is back.
    await user.type(within(toGroup()).getByPlaceholderText('Add…'), 'not-an-address{Enter}')
    await waitFor(() => expect(posted('preview')).toHaveLength(2))
    expect(sendButton()).toBeDisabled()
    await user.click(within(toGroup()).getByRole('button', { name: 'Remove not-an-address' }))
    await user.type(within(toGroup()).getByPlaceholderText('Add…'), 'export@eisa.com.br{Enter}')
    await ready()
    expect(posted('preview').at(-1)!.body).toEqual({
      action: 'preview', kind: 'stuffing', rowKeys: ['a'], lang: 'en', to: ['export@eisa.com.br'],
    })
  })

  it('disables Send from click until the response arrives', async () => {
    let release!: (r: Response) => void
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      if (body.action === 'preview') return json(draft())
      return new Promise<Response>(resolve => { release = resolve })
    })
    const { user, onSent } = setup()
    await ready()

    await user.dblClick(sendButton())
    await user.click(sendButton())
    expect(posted('send')).toHaveLength(1)
    expect(sendButton()).toBeDisabled()
    expect(posted('send')[0]).toEqual({
      url: '/api/ss-tracker/requests?lab=lab1',
      body: {
        action: 'send', kind: 'stuffing', rowKeys: ['a'], lang: 'en',
        to: ['ana@eisa.com.br'], cc: [QC], subject: 'Stuffing date / Eisa for Ahold / Contract no. 43163/26',
      },
    })

    await act(async () => release(json(SENT)))
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1))
    expect(posted('send')).toHaveLength(1)
  })

  it('walks two shippers in turn: 1 of 2, then 2 of 2, then onSent', async () => {
    const rows = [
      ssRow({ rowKey: 'a', shipperId: 'sh1', shipperName: 'Eisa', contractLabel: '43163/26', clientRef: 'IR1' }),
      ssRow({ rowKey: 'b', shipperId: 'sh2', shipperName: 'Cooxupé', contractLabel: '42977/26', clientRef: 'IR2' }),
      ssRow({ rowKey: 'c', shipperId: 'sh1', shipperName: 'Eisa', contractLabel: '43170/26', clientRef: null }),
    ]
    const { user, onSent, onClose } = setup({ rowKeys: ['a', 'b', 'c'], rows })
    await ready()
    expect(screen.getByRole('heading', { name: 'Ask Eisa for the stuffing date · 1 of 2' })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Contracts in this request' })).getAllByRole('listitem')
      .map(li => li.textContent)).toEqual(['43163/26 · IR1', '43170/26'])
    expect(posted('preview').map(c => c.body.rowKeys)).toEqual([['a', 'c']])

    await user.click(sendButton())
    expect(await screen.findByRole('heading', { name: 'Ask Cooxupé for the stuffing date · 2 of 2' })).toBeInTheDocument()
    await ready()
    expect(posted('preview').map(c => c.body.rowKeys)).toEqual([['a', 'c'], ['b']])
    expect(onSent).not.toHaveBeenCalled()

    await user.click(sendButton())
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1))
    expect(posted('send').map(c => c.body.rowKeys)).toEqual([['a', 'c'], ['b']])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('one shipper with rows in two labs gets one email per lab, in the order first ticked', async () => {
    const rows = [
      ssRow({ rowKey: 'a', shipperId: 'sh1', shipperName: 'Eisa', laboratoryId: 'lab-santos', contractLabel: '43163/26', clientRef: 'IR1' }),
      ssRow({ rowKey: 'b', shipperId: 'sh1', shipperName: 'Eisa', laboratoryId: 'lab-bue', contractLabel: '42977/26', clientRef: 'IR2' }),
      ssRow({ rowKey: 'c', shipperId: 'sh1', shipperName: 'Eisa', laboratoryId: 'lab-santos', contractLabel: '43170/26', clientRef: 'IR3' }),
    ]
    const { user, onSent } = setup({ kind: 'send_ss', rowKeys: ['a', 'b', 'c'], rows })
    await ready()
    // The row has no lab name, so the title stays the shipper's.
    expect(screen.getByRole('heading', { name: 'Ask Eisa to send the SS · 1 of 2' })).toBeInTheDocument()
    expect(posted('preview').map(c => c.body.rowKeys)).toEqual([['a', 'c']])

    await user.click(sendButton())
    expect(await screen.findByRole('heading', { name: 'Ask Eisa to send the SS · 2 of 2' })).toBeInTheDocument()
    await ready()
    // A new composer for the second lab: its own preview and To, not the first one's.
    expect(posted('preview').map(c => c.body.rowKeys)).toEqual([['a', 'c'], ['b']])
    expect(posted('preview')[1].body).toEqual({ action: 'preview', kind: 'send_ss', rowKeys: ['b'] })
    await user.click(sendButton())
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1))
    expect(posted('send').map(c => c.body.rowKeys)).toEqual([['a', 'c'], ['b']])
  })

  it('switching to PT asks for a new preview with lang pt', async () => {
    const { user } = setup()
    await ready()
    fetchMock.mockImplementationOnce(async () =>
      json(draft({ lang: 'pt', subject: 'Data de estufagem / Eisa para Ahold / Contrato 43163/26', html: '<p>Prezada Ana,</p>' })))
    await user.click(screen.getByRole('radio', { name: 'PT' }))
    expect(sendButton()).toBeDisabled()
    await waitFor(() => expect(posted('preview')).toHaveLength(2))
    expect(posted('preview')[1].body).toEqual({
      action: 'preview', kind: 'stuffing', rowKeys: ['a'], lang: 'pt', to: ['ana@eisa.com.br'],
    })
    await ready()
    // The subject was not touched, so it follows the new draft.
    expect(screen.getByLabelText('Subject')).toHaveValue('Data de estufagem / Eisa para Ahold / Contrato 43163/26')
    expect(screen.getByTitle('Email preview').getAttribute('srcdoc')).toContain('Prezada Ana,')
    await user.click(sendButton())
    await waitFor(() => expect(posted('send')).toHaveLength(1))
    expect(posted('send')[0].body.lang).toBe('pt')
  })

  it('keeps a subject the sender edited when the preview comes back', async () => {
    const { user } = setup()
    await ready()
    const subject = screen.getByLabelText('Subject')
    await user.clear(subject)
    await user.type(subject, 'Stuffing date please')
    await user.click(screen.getByRole('radio', { name: 'PT' }))
    await waitFor(() => expect(posted('preview')).toHaveLength(2))
    await ready()
    expect(subject).toHaveValue('Stuffing date please')
  })

  it('leaves out finished, unknown and shipperless rows, and says so', async () => {
    const rows = [
      ssRow({ rowKey: 'a' }),
      ssRow({ rowKey: 'done', finished: 'received', finishedOn: '2026-12-20' }),
      ssRow({ rowKey: 'none', shipperId: null, shipperName: '' }),
    ]
    setup({ rowKeys: ['done', 'a', 'gone', 'none'], rows })
    await ready()
    expect(posted('preview')[0].body.rowKeys).toEqual(['a'])
    expect(screen.getByText('2 finished rows were left out.')).toBeInTheDocument()
    expect(screen.getByText('1 row without a shipper was left out.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Ask Eisa for the stuffing date' })).toBeInTheDocument()
  })

  it('has nothing to ask when every ticked row is finished: no preview, Send off', async () => {
    const { user, onClose } = setup({ rowKeys: ['done'], rows: [ssRow({ rowKey: 'done', finished: 'closed' })] })
    expect(screen.getByText('Nothing to ask: the ticked rows are finished.')).toBeInTheDocument()
    expect(screen.getByText('1 finished row was left out.')).toBeInTheDocument()
    expect(sendButton()).toBeDisabled()
    expect(fetchMock).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Copy me puts the signed-in user in Cc once', async () => {
    const { user } = setup()
    await ready()
    const copyMe = screen.getByRole('button', { name: 'Copy me' })
    await user.click(copyMe)
    expect(within(ccGroup()).getByRole('button', { name: 'Remove anderson@wolthers.com' })).toBeInTheDocument()
    expect(copyMe).toBeDisabled()
    await user.click(sendButton())
    await waitFor(() => expect(posted('send')).toHaveLength(1))
    expect(posted('send')[0].body.cc).toEqual([QC, 'anderson@wolthers.com'])
    // A Cc change does not change the greeting: no new preview.
    expect(posted('preview')).toHaveLength(1)
  })

  it('shows why a send failed and sends nothing again by itself', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      if (body.action === 'preview') return json(draft())
      return json({ error: 'Graph answered 503' }, 502)
    })
    const { user, onSent } = setup()
    await ready()
    await user.click(sendButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Email not sent: Graph answered 503')
    expect(posted('send')).toHaveLength(1)
    expect(onSent).not.toHaveBeenCalled()

    fetchMock.mockImplementationOnce(async () => json({ error: 'finished_row' }, 400))
    await user.click(sendButton())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The list changed. Close and try again.'))

    fetchMock.mockImplementationOnce(async () => json({ error: 'Graph answered 503' }, 502))
    await user.click(sendButton())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Email not sent: Graph answered 503'))
    fetchMock.mockImplementationOnce(async () => json({ error: 'mixed_labs' }, 400))
    await user.click(sendButton())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The list changed. Close and try again.'))

    fetchMock.mockImplementationOnce(async () => json({ error: 'invalid_address', addresses: ['x@y', 'z'] }, 400))
    await user.click(sendButton())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Check the addresses: x@y, z'))

    fetchMock.mockImplementationOnce(async () => json({ error: 'This laboratory can be viewed from here, not changed' }, 403))
    await user.click(sendButton())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This laboratory can be viewed from here, not changed'))
    expect(posted('send')).toHaveLength(6)
  })

  it('a preview that fails says why, keeps Send off, and is asked again only on Try again', async () => {
    fetchMock.mockImplementationOnce(async () => json({ error: 'unknown_row' }, 400))
    const { user } = setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('The list changed. Close and try again.')
    expect(sendButton()).toBeDisabled()
    expect(posted('preview')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await ready()
    expect(posted('preview')).toHaveLength(2)
    // Nothing had been shown yet, so the second try still lets the server fill To.
    expect(posted('preview')[1].body).toEqual({ action: 'preview', kind: 'stuffing', rowKeys: ['a'] })
    expect(toGroup()).toHaveTextContent('ana@eisa.com.br')
  })

  it('a sent email whose log failed shows the warning before moving on', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      if (body.action === 'preview') return json(draft())
      return json({ ...SENT, logError: 'Sent, but the request count could not be saved' })
    })
    const { user, onSent } = setup()
    await ready()
    await user.click(sendButton())
    expect(await screen.findByText('Sent, but the request count could not be saved')).toBeInTheDocument()
    expect(onSent).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(posted('send')).toHaveLength(1)
  })

  it('closing after one shipper was sent still reloads the rows', async () => {
    const rows = [
      ssRow({ rowKey: 'a', shipperId: 'sh1', shipperName: 'Eisa' }),
      ssRow({ rowKey: 'b', shipperId: 'sh2', shipperName: 'Cooxupé' }),
    ]
    const { user, onSent, onClose } = setup({ rowKeys: ['a', 'b'], rows })
    await ready()
    await user.click(sendButton())
    await screen.findByRole('heading', { name: 'Ask Cooxupé for the stuffing date · 2 of 2' })
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })
})
