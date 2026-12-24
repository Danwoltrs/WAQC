// src/lib/ss-tracker/send.ts
// A request to a shipper: which tracker rows it covers, who it goes to, the email, and the send with
// its log. Recipients are the shipper's contacts ticked "QC certificates" or "Shipping documents" that
// the row's lab owns (spec D10), never a fallback. A real send always copies head office; a sandbox
// send reaches the test recipient only and does not count. The internal sample number is never read.
import { randomUUID } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { HOUSE_CC, NO_NAME_GREETING, resolvePanel, type ContactRow } from '@/lib/approval-notification/resolve-panels'
import type { PanelPrefill } from '@/lib/approval-notification/types'
import { sendMail } from '@/lib/graph/send'
import { isValidEmail } from '@/lib/html'
import { fetchOwnedContacts, ownerLabForSample } from '@/lib/qc-contacts/owned-rows'
import { sellerLanguage } from '@/lib/seller-requests/language'
import { buildRequestEmail, type EmailContractLine, type RequestEmailInput } from './email'
import type { RequestKind, SsRow } from './types'

export const SS_REQUEST_PURPOSES = ['qc_certificates', 'shipping_documents']

/** The mailbox every QC email goes out from, as the certificate sends use it. */
const QC_MAILBOX = process.env.MICROSOFT_GRAPH_MAILBOX || 'qualitycontrol@wolthers.com'
const CONTACT_COLS = 'id, company_id, email, name, nickname, role, is_primary, is_group, routing_purposes, owner_lab_id'

type Lang = 'en' | 'pt'

export interface RequestDraft {
  shipperId: string; shipperName: string; clientName: string; kind: RequestKind; nth: number; lang: Lang
  to: string[]; cc: string[]; greeting: string; subject: string; html: string; text: string
  noTaggedContacts: boolean; rowKeys: string[]
}

export type PickError = 'unknown_row' | 'finished_row' | 'no_shipper' | 'mixed_shippers' | 'mixed_labs'

export type RecipientCheck =
  | { to: string[]; cc: string[] }
  | { error: 'empty_to' }
  | { error: 'invalid_address'; addresses: string[] }

export interface RequestSend {
  to: string[]; cc: string[]; subject: string; userId: string; senderEmail?: string; senderName?: string
}

export interface RequestSent {
  batchId: string; sandbox: boolean
  /** Set when the email went out but a log row could not be written. */
  logError?: string
}

interface OwnedContact {
  id: string; company_id: string; email: string | null; name: string | null; nickname: string | null
  role: string | null; is_primary: boolean | null; is_group: boolean | null; routing_purposes: string[] | null
  owner_lab_id: string | null
}

// PostgREST builders, untyped: the generated types know neither the tracker tables nor every column read here.
type Query = any

const distinct = (values: (string | null | undefined)[]): string[] =>
  [...new Set(values.filter((v): v is string => typeof v === 'string' && v.trim() !== ''))]

/** Each address once, compared case-insensitively; the first spelling is kept. */
function dedupeEmails(list: string[]): string[] {
  const seen = new Set<string>()
  return list.filter((e) => {
    const k = e.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/**
 * The posted rows, in the tracker's order. Every key must be one of the caller's loaded rows (a key from
 * another lab, or made up, is unknown), still open, of one shipper and of one laboratory: the email's lab
 * address and the contacts it goes to are the first row's lab's, so two labs never share an email.
 */
export function pickRows(rows: SsRow[], rowKeys: string[]): { rows: SsRow[] } | { error: PickError } {
  const wanted = new Set(rowKeys)
  const known = new Set(rows.map((r) => r.rowKey))
  if (wanted.size === 0 || [...wanted].some((k) => !known.has(k))) return { error: 'unknown_row' }
  const picked = rows.filter((r) => wanted.has(r.rowKey))
  if (picked.some((r) => r.finished != null)) return { error: 'finished_row' }
  if (picked.some((r) => !r.shipperId)) return { error: 'no_shipper' }
  if (new Set(picked.map((r) => r.shipperId)).size > 1) return { error: 'mixed_shippers' }
  if (new Set(picked.map((r) => r.laboratoryId)).size > 1) return { error: 'mixed_labs' }
  return { rows: picked }
}

/** A list of addresses as it is sent: each trimmed, blanks dropped, each once (case-insensitive). */
export function cleanAddresses(list: string[]): string[] {
  return dedupeEmails(list.map((e) => e.trim()).filter(Boolean))
}

/**
 * The addresses the sender chose: cleaned, and a Cc already in To left out. Every one must be a valid
 * address (the shared contacts table is written unvalidated) and To not empty.
 */
export function cleanRecipients(to: string[], cc: string[]): RecipientCheck {
  const cleanTo = cleanAddresses(to)
  const inTo = new Set(cleanTo.map((e) => e.toLowerCase()))
  const cleanCc = cleanAddresses(cc).filter((e) => !inTo.has(e.toLowerCase()))
  const invalid = [...cleanTo, ...cleanCc].filter((e) => !isValidEmail(e))
  if (invalid.length > 0) return { error: 'invalid_address', addresses: invalid }
  if (cleanTo.length === 0) return { error: 'empty_to' }
  return { to: cleanTo, cc: cleanCc }
}

/** As send-queue's buildOwnedPanels maps an owned contact: `is_group` is the group-mailbox flag. */
const toContactRow = (r: OwnedContact): ContactRow => ({
  company_id: r.company_id,
  email: r.email,
  name: r.name,
  nickname: r.nickname ?? null,
  role: r.role,
  is_primary: r.is_primary,
  is_group_mailbox: r.is_group ?? null,
  routing_purposes: r.routing_purposes ?? null,
  owner_lab_id: r.owner_lab_id ?? null,
})

/** The shipper's language; English when it cannot be read, as the certificate sends do. */
async function shipperLanguage(db: SupabaseClient, shipperId: string): Promise<Lang> {
  const { data, error } = await (db as Query)
    .from('companies')
    .select('preferred_language, country, state')
    .eq('id', shipperId)
    .maybeSingle()
  if (error) {
    console.error('[ss-tracker] shipper language read failed; writing in English:', error)
    return 'en'
  }
  return sellerLanguage(data ?? null)
}

/** The lab the SS is sent to: its name, the street, then zip and city; empty parts left out. */
async function labBlock(db: SupabaseClient, labId: string | null): Promise<RequestEmailInput['lab']> {
  if (!labId) return null
  const { data, error } = await (db as Query)
    .from('laboratories')
    .select('name, address, city, zip_code')
    .eq('id', labId)
    .maybeSingle()
  if (error) throw new Error(`SS tracker: could not read the laboratory: ${error.message ?? String(error)}`)
  if (!data) return null
  const part = (v: string | null | undefined) => (v ?? '').trim()
  const cityLine = [part(data.zip_code), part(data.city)].filter(Boolean).join(' ')
  return { name: part(data.name), addressLines: [part(data.address), cityLine].filter(Boolean) }
}

/**
 * The greeting of the To that goes out. The ticked contacts' greeting (one person by name) only while the
 * To is exactly those contacts, compared as a case-insensitive set; a To edited by hand is greeted "all",
 * so nobody is greeted by someone else's name.
 */
function greetingFor(panel: PanelPrefill, to: string[] | undefined): string {
  if (!to) return panel.greeting
  const sent = new Set(to.map((e) => e.trim().toLowerCase()).filter(Boolean))
  const ticked = new Set(panel.to.map((c) => c.email.toLowerCase()))
  const same = sent.size === ticked.size && [...sent].every((e) => ticked.has(e))
  return same ? panel.greeting : NO_NAME_GREETING
}

const lineOf = (r: SsRow): EmailContractLine => ({
  contract: r.contractLabel, sellerRef: r.sellerRef, buyerRef: r.clientRef, quality: r.quality,
  bags: r.bags, vessel: r.vessel, etd: r.etd,
})

/**
 * The email for rows of one shipper (pickRows first). It counts as the highest next request of the rows;
 * To is prefilled from the shipper's ticked contacts only, so a shipper with none gets an empty To.
 * `opts.to`: the To the sender chose (cleaned); the greeting follows it. The prefilled `to` stays as is.
 */
export async function draftRequest(
  db: SupabaseClient,
  rows: SsRow[],
  kind: RequestKind,
  opts: { lang?: Lang; signatureHtml: string | null; today: string; to?: string[] },
): Promise<RequestDraft> {
  const first = rows[0]
  const shipperId = first?.shipperId
  if (!shipperId) throw new Error('SS tracker: a request needs rows of one shipper')

  const ownerLab = await ownerLabForSample(db, first.laboratoryId)
  const [contacts, lang, lab] = await Promise.all([
    fetchOwnedContacts<OwnedContact>(db, [shipperId], ownerLab, { withEmailOnly: true, columns: CONTACT_COLS }),
    opts.lang ? Promise.resolve(opts.lang) : shipperLanguage(db, shipperId),
    kind === 'send_ss' ? labBlock(db, first.laboratoryId) : Promise.resolve(null),
  ])
  const panel = resolvePanel(contacts.map(toContactRow), shipperId, null, QC_MAILBOX, SS_REQUEST_PURPOSES)

  const nth = Math.max(...rows.map((r) => r.nextNth[kind]))
  const clientName = distinct(rows.map((r) => r.clientName)).join(', ')
  const greeting = greetingFor(panel, opts.to)
  const email = buildRequestEmail({
    kind, nth, lang, shipperName: first.shipperName, clientName, greeting,
    lines: rows.map(lineOf), today: opts.today, lab, signatureHtml: opts.signatureHtml,
  })
  const to = panel.to.map((c) => c.email)
  return {
    shipperId, shipperName: first.shipperName, clientName, kind, nth, lang,
    to, cc: panel.cc.map((c) => c.email), greeting,
    subject: email.subject, html: email.html, text: email.text,
    noTaggedContacts: to.length === 0, rowKeys: rows.map((r) => r.rowKey),
  }
}

/** The sys contract the message files under: only when every row is of the same linked contract. */
function contractIdOf(rows: SsRow[]): string | null {
  const keys = distinct(rows.map((r) => r.contractKey))
  return keys.length === 1 && keys[0].startsWith('c:') ? keys[0].slice(2) : null
}

/** The one client of the rows, or null. */
function clientIdOf(rows: SsRow[]): string | null {
  const ids = new Set(rows.map((r) => r.clientId))
  return ids.size === 1 ? [...ids][0] : null
}

/** supabase-js answers a failed write with `{ error }`; a thrown one is caught the same way. */
const settled = (q: PromiseLike<any>): Promise<{ data?: any; error?: unknown }> =>
  Promise.resolve(q).then((r) => r ?? {}, (e: unknown) => ({ error: e }))

/**
 * Sends the draft (re-built on the server) to the chosen addresses and logs it: one email_messages row,
 * then one ss_requests row per tracker row with that row's own next count. A Graph failure is thrown
 * and nothing is logged. Once the email is out, a log that fails is reported in `logError`, not thrown.
 */
export async function sendRequest(
  db: SupabaseClient,
  draft: RequestDraft,
  rows: SsRow[],
  send: RequestSend,
): Promise<RequestSent> {
  if (send.to.length === 0) throw new Error('SS tracker: a request needs a recipient')
  const testTo = process.env.MICROSOFT_GRAPH_TEST_RECIPIENT
  const sandbox = !!testTo
  const chosen = send.subject.trim() || draft.subject
  const to = testTo ? [testTo] : send.to
  // Locked: a real send always copies head office. A sandbox send copies nobody.
  const cc = testTo ? [] : dedupeEmails([...send.cc, HOUSE_CC])
  const subject = testTo ? `[TEST] ${chosen}` : chosen

  const ids = (await sendMail({
    mailbox: QC_MAILBOX,
    to,
    cc: testTo ? undefined : cc,
    subject,
    bodyText: draft.text,
    bodyHtml: draft.html,
    saveToSentItems: true,
    senderEmail: send.senderEmail,
    senderName: send.senderName,
    returnIds: true,
  })) ?? null

  const batchId = randomUUID()
  const sentAt = new Date().toISOString()
  const unsaved: string[] = []

  const message = await settled((db as Query)
    .from('email_messages')
    .insert({
      direction: 'outbound',
      status: 'sent',
      mailbox: QC_MAILBOX,
      from_email: QC_MAILBOX,
      sender_email: send.senderEmail ?? null,
      to_recipients: to.map((e) => ({ email: e })),
      cc_recipients: cc.map((e) => ({ email: e })),
      subject,
      body_text: draft.text,
      body_html: draft.html,
      contract_id: contractIdOf(rows),
      buyer_id: clientIdOf(rows),
      seller_id: draft.shipperId,
      sent_at: sentAt,
      sent_by: send.userId,
      metadata: {
        source: 'ss_tracker',
        kind: draft.kind,
        batch_id: batchId,
        row_keys: rows.map((r) => r.rowKey),
        // Two legs of one contract share their PSS: each sample once.
        sample_ids: distinct(rows.map((r) => r.pssSampleId)),
        nth: draft.nth,
        sandbox,
        company_id: draft.shipperId,
      },
    })
    .select('id')
    .single())
  if (message.error) {
    console.error('[ss-tracker] sent, but the email could not be logged:', message.error)
    unsaved.push('the email log')
  }

  const requests = await settled((db as Query)
    .from('ss_requests')
    .insert(rows.map((r) => ({
      row_key: r.rowKey,
      contract_key: r.contractKey,
      shipment_id: r.shipmentId,
      pss_sample_id: r.pssSampleId,
      kind: draft.kind,
      nth: r.nextNth[draft.kind],
      batch_id: batchId,
      email_message_id: message.error ? null : message.data?.id ?? null,
      to_recipients: to,
      cc_recipients: cc,
      subject,
      lang: draft.lang,
      graph_conversation_id: ids?.conversationId ?? null,
      internet_message_id: ids?.internetMessageId ?? null,
      sandbox,
      sent_by: send.userId,
      sent_at: sentAt,
    }))))
  if (requests.error) {
    // Without these rows the next request of these rows counts as this one again.
    console.error('[ss-tracker] sent, but the requests could not be logged:', requests.error)
    unsaved.push('the request count')
  }

  return unsaved.length
    ? { batchId, sandbox, logError: `Sent, but ${unsaved.join(' and ')} could not be saved` }
    : { batchId, sandbox }
}
