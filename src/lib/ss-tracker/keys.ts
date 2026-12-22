// src/lib/ss-tracker/keys.ts
// The keys a tracker row is known by, in one place. A row's own key is `<contract key>|<leg or none>`.
// Its earlier keys are the keys its state, requests and changes were saved under before the contract was
// known as it is now: before sys had legs, before the PSS was linked to its sys contract, or before a
// number of higher rank (buyer nr over QC-client nr over Wolthers nr) was filled in. The loader reads by
// these keys (storedContractKeysOf, eventRowKeysOf); derive inherits by them (earlierRowKeysByGroup,
// rowKeysOf, stateOfKeys); row-actions carries the inherited state over and send counts the inherited
// requests through the row these build.

export function normalizeContractNr(nr: string | null | undefined): string | null {
  if (nr == null) return null
  const v = nr.trim().replace(/\s+/g, ' ').toUpperCase()
  return v === '' ? null : v
}

/** The contract numbers of a sample, as derive and the loader compare them. */
export type Numbered = {
  client_id: string | null
  buyer_contract_nr: string | null
  qc_client_contract_nr: string | null
  wolthers_contract_nr: string | null
}
/** A sample as its contract key is made: the sys contract, else client + number. */
export type Keyed = Numbered & { contract_id: string | null }

export function contractKeyOf(s: Keyed): string | null {
  if (s.contract_id) return `c:${s.contract_id}`
  if (!s.client_id) return null
  const nr =
    normalizeContractNr(s.buyer_contract_nr) ??
    normalizeContractNr(s.qc_client_contract_nr) ??
    normalizeContractNr(s.wolthers_contract_nr)
  return nr ? `n:${s.client_id}:${nr}` : null
}

export function rowKeyOf(contractKey: string, shipmentId: string | null): string {
  return `${contractKey}|${shipmentId ?? 'none'}`
}

/** `n:<client>:<NR>` for every contract number a sample carries, in contractKeyOf's order: buyer, QC client, Wolthers. */
export function numberForms(s: Numbered): string[] {
  if (!s.client_id) return []
  const nrs = [s.buyer_contract_nr, s.qc_client_contract_nr, s.wolthers_contract_nr].map(normalizeContractNr)
  return [...new Set(nrs.filter((nr): nr is string => nr != null).map(nr => `n:${s.client_id}:${nr}`))]
}

/** Every contract key a sample can have had: its sys contract (`c:<id>`), then each of its number forms. */
export function contractKeyForms(s: Keyed): string[] {
  return [...(s.contract_id ? [`c:${s.contract_id}`] : []), ...numberForms(s)]
}

/**
 * The contract keys tracker rows and requests of these samples may be stored under (ss_tracker_rows and
 * ss_requests carry the row's contract key when written): every form every sample can have had.
 */
export function storedContractKeysOf(samples: Keyed[]): string[] {
  return [...new Set(samples.flatMap(contractKeyForms))]
}

/**
 * Every row key a row of these contracts can have had: `<contract key>|none` for each contract key (a row
 * before sys had legs, or known by number only) and `c:<contract>|<leg>` for each leg. ss_events carries
 * the row key only; derive keeps each row's own and earlier keys out of these.
 */
export function eventRowKeysOf(contractKeys: string[], legs: { id: string; contract_id: string }[]): string[] {
  return [...new Set([
    ...contractKeys.map(key => rowKeyOf(key, null)),
    ...legs.map(leg => rowKeyOf(`c:${leg.contract_id}`, leg.id)),
  ])]
}

/**
 * The earlier row keys of each contract group (group key → its live PSS, oldest first): `<form>|none` for
 * the group's own key and every contract key form of every member, linked or not. A form two groups can
 * claim says nothing about which one it was, so it is inherited by neither. Order, for the state lookup:
 * the group's key (a sys contract before it had legs), then the members newest first, each in
 * contractKeyForms order (a number of higher rank is the later one).
 */
export function earlierRowKeysByGroup(groups: Map<string, Keyed[]>): Map<string, string[]> {
  const formsOf = new Map<string, string[]>()
  const claims = new Map<string, number>()
  for (const [key, members] of groups) {
    const forms = [...new Set([key, ...[...members].reverse().flatMap(contractKeyForms)])]
    formsOf.set(key, forms)
    for (const form of forms) claims.set(form, (claims.get(form) ?? 0) + 1)
  }
  return new Map([...formsOf].map(([key, forms]) =>
    [key, forms.filter(form => claims.get(form) === 1).map(form => rowKeyOf(form, null))]))
}

/** The keys a row is read by: its own first, then its earlier ones. */
export function rowKeysOf(row: { rowKey: string; legacyRowKeys: string[] }): string[] {
  return [row.rowKey, ...row.legacyRowKeys.filter(k => k !== row.rowKey)]
}

/** The state under the first of `keys` that has one: a row's own, else its first earlier key with state. */
export function stateOfKeys<S>(keys: string[], state: Map<string, S>): S | undefined {
  for (const key of keys) {
    const found = state.get(key)
    if (found != null) return found
  }
  return undefined
}

const TBI = new Set(['T.B.I.', 'T.B.I', 'TBI', 'TO BE INFORMED', ''])

export function isTbiShipper(name: string | null | undefined): boolean {
  return TBI.has((name ?? '').trim().toUpperCase())
}

export function pickShipperId(
  shipperId: string | null,
  sellerId: string | null,
  nameOf: (id: string) => string | null,
): string | null {
  if (shipperId == null || isTbiShipper(nameOf(shipperId))) return sellerId
  return shipperId
}
