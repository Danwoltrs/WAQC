export function normalizeContractNr(nr: string | null | undefined): string | null {
  if (nr == null) return null
  const v = nr.trim().replace(/\s+/g, ' ').toUpperCase()
  return v === '' ? null : v
}

export function contractKeyOf(s: {
  contract_id: string | null
  client_id: string | null
  buyer_contract_nr: string | null
  qc_client_contract_nr: string | null
  wolthers_contract_nr: string | null
}): string | null {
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
