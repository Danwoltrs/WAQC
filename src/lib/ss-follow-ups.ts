import { siblingAsSample } from '@/lib/pss-picker-option'
import { contractDisplayNumber, type ContractFamilyContract, type ContractFamilyMember } from '@/lib/contract-family'

/**
 * The other contracts a shipment sample's PSS (or sys contract family) covers.
 *
 * A PSS is one physical sample that stands for every contract of a lot, so the
 * intake registers it once and adds a sibling row per contract. A shipment
 * sample is drawn per shipment: each contract's SS is a sample of its own,
 * with its own grading and its own certificate. So when an SS links a PSS
 * that covers several contracts, the other contracts are NOT added to this
 * SS as sub-contracts; they are listed, and after this SS is created the
 * intake offers to register an SS for each of them (Daniel 2026-12-07: the
 * wizard proposed them as sub-contract rows only when the PSS's first
 * contract was picked, which looked random).
 */
export type SsFollowUp =
  /** An SS for this PSS sample (a lab unit or one of its contract siblings). */
  | { kind: 'pss'; id: string; contractId: string | null; label: string }
  /** An SS for this sys contract (a family member, when no PSS is in WAQC). */
  | { kind: 'contract'; id: string; contractNumber: string; label: string }

const str = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s === '' ? null : s
}

/** "Rothfos P101421-1": the buyer and its reference, whichever exist. */
const buyerPart = (name: unknown, ref: unknown): string | null =>
  [str(name), str(ref)].filter(Boolean).join(' ') || null

/**
 * How a contract is named to the person registering it: its Wolthers number,
 * the seller's ref and the buyer with its ref. Never the internal lab number.
 */
export function pssFollowUpLabel(sample: any): string {
  const parts = [
    str(sample.wolthers_contract_nr),
    str(sample.seller_contract_nr) ?? str(sample.supplier_contract_nr),
    buyerPart(sample.importer_name ?? sample.qc_client_name, sample.buyer_contract_nr),
  ].filter((p): p is string => Boolean(p))
  return parts.join(' · ') || 'Contract'
}

/**
 * Every other contract of the PSS lot `pickedId` belongs to, whether the
 * picked row is the lab unit or one of its siblings. Empty when the PSS covers
 * one contract or is not in the list.
 */
export function pssFollowUps(approvedPss: any[], pickedId: string): SsFollowUp[] {
  if (!pickedId) return []
  const labUnit = approvedPss.find(
    (lu) =>
      lu?.id === pickedId ||
      (Array.isArray(lu?.sub_contracts) && lu.sub_contracts.some((sc: any) => sc?.id === pickedId)),
  )
  if (!labUnit) return []
  const siblings: any[] = Array.isArray(labUnit.sub_contracts) ? labUnit.sub_contracts.filter((sc: any) => sc?.id) : []
  const members = [labUnit, ...siblings.map((sc) => siblingAsSample(labUnit, sc))]
  return members
    .filter((m) => m.id !== pickedId)
    .map((m) => ({ kind: 'pss' as const, id: String(m.id), contractId: str(m.contract_id), label: pssFollowUpLabel(m) }))
}

/** The other contracts of a sys contract family, as SS follow-ups. */
export function contractFamilyFollowUps(family: ContractFamilyMember<ContractFamilyContract>[] | undefined): SsFollowUp[] {
  return (family ?? []).map((m) => {
    const number = contractDisplayNumber(m)
    const buyer = m.buyer ? m.buyer.fantasy_name || m.buyer.name : null
    const label = [number, str(m.seller_reference), buyerPart(buyer, m.buyer_reference)].filter(Boolean).join(' · ')
    return { kind: 'contract' as const, id: m.id, contractNumber: number, label }
  })
}

/**
 * Drops the follow-ups that already have a live SS: one linked to that PSS
 * sample, or filed on that contract.
 */
export function withoutRegistered(
  items: SsFollowUp[],
  registered: { pssIds: Iterable<string>; contractIds: Iterable<string> },
): SsFollowUp[] {
  const pss = new Set(registered.pssIds)
  const contracts = new Set(registered.contractIds)
  return items.filter((item) =>
    item.kind === 'pss'
      ? !pss.has(item.id) && !(item.contractId && contracts.has(item.contractId))
      : !contracts.has(item.id),
  )
}
