import { describe, it, expect } from 'vitest'
import {
  CONTRACT_STEP,
  DETAILS_STEP,
  QC_STEPS,
  REVIEW_STEP,
  STEP_AFTER_CONTRACT_LINK,
  nextStep,
  previousStep,
  stepIssues,
  submitIssues,
} from './wizard'
import type { FormData } from './types'

function form(over: Partial<FormData> = {}): FormData {
  return {
    sample_category: 'qc', awb_number: '', courier_name: '', is_quick_look: false, recipients: [],
    seller: 'StoneX Switzerland SA', seller_contract_nr: '15649', exporter_sample_number: '148',
    same_seller_shipper: true, shipper: '', shipper_contract_nr: '',
    importer: 'Blaser', importer_contract_nr: '106761', importer_is_qc_client: true,
    qc_client: '', qc_client_contract_nr: '', supplier: '', supplier_contract_nr: '',
    roaster: '', roaster_contract_nr: '', end_client: '', end_client_contract_nr: '',
    client_id: 'client-1', laboratory_id: 'lab-1', origin: 'Brazil', micro_origin: '', processing_method: '',
    sample_type: 'pss', linked_pss_sample_id: '', quality_spec_id: 'spec-1', quality_name: '14/16 FC',
    hide_exporter_on_label: false, certifications: [], crop_year: '26/27',
    wolthers_contract_nr: '42196/26', exporter_contract_nr: '', ico_number: '', container_nr: '',
    bag_type: 'jute_bag', bag_liner: '', bag_weight_kg: '60', container_count: '2', container_size: "20'", bags_per_box: '', mt_per_box: '', shipment_month: '2026-08', arrival_date: '2026-09-28', notes: '', photo_file: null,
    contracts: [], selected_contract: null, contract_prefilled_fields: [], contract_resolution: null,
    ...over,
  }
}

describe('the QC intake wizard', () => {
  it('has three steps: contract, sample details with quantity, review with sub-contracts', () => {
    expect(QC_STEPS.map((s) => s.id)).toEqual([CONTRACT_STEP, DETAILS_STEP, REVIEW_STEP])
    expect(QC_STEPS).toHaveLength(3)
  })

  // A pick goes straight to the details step, never past it: that is where
  // the sample reference and the shipper are checked.
  it('takes a contract link to the details step', () => {
    expect(STEP_AFTER_CONTRACT_LINK).toBe(DETAILS_STEP)
  })

  it('moves one step at a time, never past the review', () => {
    expect(nextStep(CONTRACT_STEP)).toBe(DETAILS_STEP)
    expect(nextStep(DETAILS_STEP)).toBe(REVIEW_STEP)
    expect(nextStep(REVIEW_STEP)).toBe(REVIEW_STEP)
    expect(previousStep(CONTRACT_STEP)).toBe(CONTRACT_STEP)
  })

  it('never blocks the contract step', () => {
    expect(stepIssues(CONTRACT_STEP, form({ seller: '', sample_type: '' }))).toEqual([])
  })

  it('lists what the details step still needs, supply chain first, then quality, then quantity', () => {
    expect(stepIssues(DETAILS_STEP, form())).toEqual([])
    expect(stepIssues(DETAILS_STEP, form({
      seller: '', same_seller_shipper: false, quality_spec_id: '', container_count: '',
    }))).toEqual(['Seller', 'Shipper', 'Quality specification', 'Boxes'])
  })

  it('asks a PSS or SS for its client, but not a type sample', () => {
    expect(stepIssues(DETAILS_STEP, form({ importer: '' }))).toEqual(['Importer or QC client'])
    expect(stepIssues(DETAILS_STEP, form({ importer: '', importer_is_qc_client: false, qc_client: 'Dunkin' }))).toEqual([])
    expect(stepIssues(DETAILS_STEP, form({ sample_type: 'type', importer: '', quality_spec_id: '' }))).toEqual([])
  })

  // Daniel 2026-12-15: "type samples dont need any info at all from shippers,
  // sellers, quantity, shipment month etc. just let us add type samples".
  it('asks a type sample for nothing but its laboratory and origin', () => {
    const bare = form({
      sample_type: 'type', seller: '', seller_contract_nr: '', exporter_sample_number: '', importer: '',
      importer_contract_nr: '', client_id: '', quality_spec_id: '', quality_name: '', crop_year: '',
      wolthers_contract_nr: '', bag_type: '', bag_weight_kg: '', container_count: '', shipment_month: '',
    })
    expect(stepIssues(DETAILS_STEP, bare)).toEqual([])
    expect(submitIssues(bare)).toEqual([])
    expect(stepIssues(DETAILS_STEP, { ...bare, same_seller_shipper: false })).toEqual([])
    expect(stepIssues(DETAILS_STEP, { ...bare, laboratory_id: '', origin: '' })).toEqual(['Laboratory', 'Origin'])
  })

  it('lets a type sample carry part of a quantity', () => {
    expect(stepIssues(DETAILS_STEP, form({ sample_type: 'type', container_count: '', bag_weight_kg: '' }))).toEqual([])
  })

  it('still asks a PSS and an SS for the seller, the shipper and the quantity', () => {
    for (const sample_type of ['pss', 'ss'] as const) {
      expect(stepIssues(DETAILS_STEP, form({ sample_type, seller: '', same_seller_shipper: false, bag_type: '' })))
        .toEqual(['Seller', 'Shipper', 'Packaging'])
    }
  })

  it('takes any number of boxes but refuses a box fuller than its container on the details step', () => {
    expect(stepIssues(DETAILS_STEP, form({ bag_type: 'bulk', container_count: '3' }))).toEqual([])
    expect(stepIssues(DETAILS_STEP, form({ bag_type: 'bulk', container_count: '1', mt_per_box: '24' }))).toEqual([
      "A 20' container holds at most 21.6 MT",
    ])
  })

  it('checks every sub-contract row with a bag type on the review step, numbered as the rows are', () => {
    const row = { ...form(), contracts: [] }
    const contract = (over: Record<string, string>) => ({
      importer: '', importer_is_qc_client: true, roaster: '', end_client: '', qc_client: '',
      wolthers_contract_nr: '', contract_id: '', buyer_contract_nr: '', roaster_contract_nr: '',
      qc_client_contract_nr: '', end_client_contract_nr: '', supplier_contract_nr: '', ico_number: '',
      container_nr: '', bag_type: '' as const, bag_liner: '', bag_weight_kg: '', container_count: '',
      container_size: "20'", bags_per_box: '', mt_per_box: '', shipment_month: '', exporter_sample_number: '', ...over,
    }) as FormData['contracts'][number]
    const withRows = { ...row, contracts: [
      contract({ bag_type: 'jute_bag', container_count: '1', bag_weight_kg: '60' }),
      contract({ bag_type: 'bulk', container_count: '1', bags_per_box: '500' }),
      contract({}),
    ] }
    expect(stepIssues(REVIEW_STEP, withRows)).toEqual([
      "Contract #3: A 20' container holds at most 21.6 MT",
    ])
    expect(stepIssues(REVIEW_STEP, form({ arrival_date: '' }))).toEqual(['Arrival date'])
  })

  it('submits only when the details and the review are both complete', () => {
    expect(submitIssues(form())).toEqual([])
    expect(submitIssues(form({ origin: '', arrival_date: '' }))).toEqual(['Origin', 'Arrival date'])
  })
})

// The CVA picker's Add sample (Daniel 2026-10-07: "add sample button here,
// which will only add specialty samples"). Being specialty is a property of
// the quality, so the specialty intake needs one of the CVA qualities, for a
// sample of any type, and the client that owns it.
describe('a specialty intake', () => {
  const specialty = { specialtyQualityIds: new Set(['spec-cva']) }

  it('is complete with a specialty quality', () => {
    expect(stepIssues(DETAILS_STEP, form({ quality_spec_id: 'spec-cva' }), specialty)).toEqual([])
  })

  it('refuses a commodity quality, or none, for any sample type', () => {
    expect(stepIssues(DETAILS_STEP, form({ quality_spec_id: 'spec-1' }), specialty)).toEqual(['Specialty quality'])
    expect(stepIssues(DETAILS_STEP, form({ sample_type: 'type', quality_spec_id: '' }), specialty)).toEqual(['Specialty quality'])
    expect(stepIssues(DETAILS_STEP, form({ sample_type: 'stocklot', quality_spec_id: '' }), specialty))
      .toEqual(['Specialty quality'])
  })

  it('needs the client that owns the quality, for any sample type', () => {
    expect(stepIssues(DETAILS_STEP, form({ sample_type: 'type', importer: '', quality_spec_id: 'spec-cva' }), specialty))
      .toEqual(['Importer or QC client'])
  })

  it('blocks the submit the same way', () => {
    expect(submitIssues(form({ quality_spec_id: 'spec-1' }), specialty)).toEqual(['Specialty quality'])
    expect(submitIssues(form({ quality_spec_id: 'spec-cva' }), specialty)).toEqual([])
  })

  it('refuses every quality while the specialty list is still unknown', () => {
    expect(stepIssues(DETAILS_STEP, form({ quality_spec_id: 'spec-cva' }), { specialtyQualityIds: new Set() }))
      .toEqual(['Specialty quality'])
  })
})
