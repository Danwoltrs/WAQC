import type { PanelPrefill, RecipientChip } from './types'

export interface ContactRow {
  company_id: string
  email: string | null
  name: string | null
  nickname: string | null
  role: string | null
  is_primary: boolean | null
  is_group_mailbox: boolean | null
  routing_purposes: string[] | null
  /** NULL: added by sys or Santos (HQ); else the laboratory that added it. */
  owner_lab_id: string | null
}

// Sys.wolthers.com "SENDS → QC certificates" checkbox writes this routing
// purpose (sys contact-detail-pane.tsx). It is the ONLY signal for who at a
// counterparty receives our QC certificate / approval emails — no fallback to a
// random primary contact.
export const QC_CERTIFICATES_PURPOSE = 'qc_certificates'

// Locked: every QC email also copies head office. Enforced server-side at send
// time so it cannot be removed in the composer; surfaced here for transparency.
export const HOUSE_CC = 'wolthers@wolthers.com'

// Greeting used when no recipient has a usable personal name or nickname —
// "Dear all," rather than the company name ("Dear Ecom Agroindustrial team,").
export const NO_NAME_GREETING = 'all'

const isInternal = (email: string): boolean => /@wolthers\.com$/i.test(email)

// Titles stored as part of a contact's name ("Mrs. Cathy Guo") — skipped so the
// greeting is "Dear Cathy," never "Dear Mrs.,".
const HONORIFIC = /^(mr|mrs|ms|miss|mx|dr|prof|sr|sra|srta|dona|dom|herr|frau|mme|mlle|m)\.?$/i

/** First name only (first non-title token), for a friendlier greeting; null when
 *  there's no usable name. A contact's nickname (when set) is preferred over this. */
function firstName(full: string | null): string | null {
  const tokens = full?.trim().split(/\s+/).filter((t) => t && !HONORIFIC.test(t)) ?? []
  return tokens[0] ?? null
}

/** Nickname as given, unless it's blank or only a title. */
function usableNickname(nick: string | null): string | null {
  const trimmed = nick?.trim()
  if (!trimmed || trimmed.split(/\s+/).every((t) => HONORIFIC.test(t))) return null
  return trimmed
}

const toChip = (r: ContactRow): RecipientChip => ({
  email: r.email as string,
  name: r.name,
  nickname: r.nickname,
  isGroupMailbox: !!r.is_group_mailbox,
})

function hasPurpose(r: ContactRow, p: string): boolean {
  return Array.isArray(r.routing_purposes) && r.routing_purposes.includes(p)
}

/**
 * Resolve one panel (seller or buyer) from the contact rows of one company.
 * TO/CC are built ONLY from contacts the company has tagged for QC certificates
 * in sys.wolthers.com — never a guessed primary/first contact and never
 * role-based extras (that previously pulled in random people).
 *
 * TO = tagged individuals (external). If a company tagged only group inboxes,
 *      those are promoted to TO so the email still has a recipient.
 * CC = QC mailbox + house office + tagged group inboxes.
 * Greeting = the TO individual's nickname/first name when there is exactly one;
 *            "all" ("Dear all,") when TO has several people or none named.
 * When a company has no tagged contact, TO is empty (the sender adds one or sets
 * the flag in sys) — we do not invent a recipient.
 * `purposes`: a contact tagged for any of them counts as tagged. QC certificates
 * only unless a caller asks for more (the SS tracker also takes shipping documents).
 */
export function resolvePanel(
  allRows: ContactRow[],
  companyId: string | null,
  _teamName: string | null,
  qcMailbox: string,
  purposes: string[] = [QC_CERTIFICATES_PURPOSE],
): PanelPrefill {
  const qcChip: RecipientChip = {
    email: qcMailbox,
    name: 'Quality Control',
    nickname: null,
    isGroupMailbox: false,
  }
  const houseChip: RecipientChip = {
    email: HOUSE_CC,
    name: 'Wolthers',
    nickname: null,
    isGroupMailbox: true,
  }
  // `_teamName` is kept in the signature (callers resolve it) but no longer used
  // for the greeting: an unnamed recipient is greeted "Dear all,".
  const fallbackTeam = NO_NAME_GREETING
  const baseCc = (): RecipientChip[] => {
    const cc: RecipientChip[] = [qcChip]
    if (!isInternal(qcMailbox) || qcMailbox.toLowerCase() !== HOUSE_CC.toLowerCase()) cc.push(houseChip)
    return cc
  }
  if (!companyId) {
    return { greeting: fallbackTeam, to: [], cc: baseCc() }
  }

  // Only this company's external contacts that are tagged for one of the purposes.
  const tagged = allRows.filter(
    (r) =>
      r.company_id === companyId &&
      !!r.email &&
      !isInternal(r.email as string) &&
      purposes.some((p) => hasPurpose(r, p)),
  )
  const individuals = tagged.filter((r) => !r.is_group_mailbox)
  const groupInboxes = tagged.filter((r) => r.is_group_mailbox)

  // Tagged individuals are the recipients; if a company tagged only group
  // inboxes, promote them to TO so the message still reaches someone.
  const toRows = individuals.length > 0 ? individuals : groupInboxes
  const ccGroupRows = individuals.length > 0 ? groupInboxes : []
  const to = toRows.map(toChip)

  // One person in TO → greet them by nickname, else just their FIRST name
  // ("Dear Sven," not "Dear Sven Drillenburg,"). Several people → "Dear all,".
  const people = to.filter((c) => !c.isGroupMailbox)
  const greetSource = people.length === 1 ? people[0] : null
  const greeting = greetSource
    ? usableNickname(greetSource.nickname) || firstName(greetSource.name) || fallbackTeam
    : fallbackTeam

  const cc = baseCc()
  const seen = new Set<string>(cc.map((c) => c.email.toLowerCase()).concat(to.map((c) => c.email.toLowerCase())))
  for (const r of ccGroupRows) {
    const email = (r.email as string).toLowerCase()
    if (!seen.has(email)) {
      cc.push(toChip(r))
      seen.add(email)
    }
  }

  return { greeting, to, cc }
}
