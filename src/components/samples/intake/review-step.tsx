'use client'

import type { SsFollowUp } from '@/lib/ss-follow-ups'
import type { StepComponentProps } from './types'
import { FinishDetails } from './finish-details'
import { ReviewSummary, type DetailsSection } from './review-summary'
import { SubContractsTable } from './sub-contracts-table'

interface ReviewStepProps extends StepComponentProps {
  onPhoto: (file: File | null) => void
  onAddContract: () => void
  onRemoveContract: (index: number) => void
  onEdit: (step: number, section?: DetailsSection) => void
  /** An SS: the other contracts of its PSS, each registered as an SS of its own after this one. */
  ssFollowUps?: SsFollowUp[]
}

/**
 * Step 3: what will be saved (grouped, each group with an Edit link back),
 * arrival date, photo and notes beside it, and the other contracts the same
 * sample covers across the full width. Submitting happens from here, with or
 * without sub-contracts.
 */
export function ReviewStep({ onPhoto, onAddContract, onRemoveContract, onEdit, ssFollowUps = [], ...props }: ReviewStepProps) {
  return (
    <div className="space-y-10">
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <ReviewSummary
          formData={props.formData}
          laboratories={props.laboratories}
          approvedPSSSamples={props.approvedPSSSamples}
          exporters={props.exporters}
          onEdit={onEdit}
        />
        <FinishDetails formData={props.formData} updateFormData={props.updateFormData} onPhoto={onPhoto} />
      </div>
      {ssFollowUps.length > 0 && (
        <div className="space-y-2 rounded-[6px] border border-l-2 border-l-[#556b2f] bg-muted/30 p-4" data-testid="ss-follow-ups-notice">
          <div className="text-[14px] font-semibold">
            The PSS also covers {ssFollowUps.length === 1 ? '1 other contract' : `${ssFollowUps.length} other contracts`}
          </div>
          <ul className="list-disc space-y-0.5 pl-5 text-sm">
            {ssFollowUps.map((f) => <li key={`${f.kind}-${f.id}`}>{f.label}</li>)}
          </ul>
          <p className="text-xs text-muted-foreground">
            Each shipment is sampled on its own, so they are not added here. Once this sample is created you will be
            asked to register a shipment sample for each.
          </p>
        </div>
      )}
      <SubContractsTable {...props} onAddContract={onAddContract} onRemoveContract={onRemoveContract} />
    </div>
  )
}
