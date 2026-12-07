'use client'

import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { CheckCircle2, ChevronRight } from 'lucide-react'
import { sampleLabelText } from '@/lib/sample-reference'
import type { SsFollowUp } from '@/lib/ss-follow-ups'
import type { CreatedSample } from './success-view'

interface SsFollowUpViewProps {
  /** The shipment sample just created. */
  created: CreatedSample
  /** The other contracts of its PSS (or contract family) with no SS yet. */
  items: SsFollowUp[]
  onRegister: (item: SsFollowUp) => void
  onDone: () => void
  asDialog?: boolean
}

/**
 * After an SS whose PSS covers several contracts: the SS is created for its
 * one contract, and each other contract is offered as a shipment sample of
 * its own (one sample per shipment, each with its own certificate). Never
 * names a sample by its internal lab number (CLAUDE.md).
 */
export function SsFollowUpView({ created, items, onRegister, onDone, asDialog = false }: SsFollowUpViewProps) {
  const Wrapper = asDialog ? 'div' : Card
  const Content = asDialog ? 'div' : CardContent
  const label = sampleLabelText(created, '')
  const contract = (created.wolthers_contract_nr ?? '').trim()
  const next = items[0]

  return (
    <Wrapper className={asDialog ? 'py-2' : 'w-full max-w-2xl mx-auto'}>
      <Content className={asDialog ? 'space-y-6' : 'pt-6 space-y-6'}>
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0 text-green-600" />
          <div className="space-y-0.5">
            <h2 className="text-[14px] font-semibold">Shipment sample created</h2>
            {(label || contract) && (
              <p className="text-sm text-muted-foreground">
                {[label, contract && `Contract #${contract}`].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <h3 className="text-[14px] font-semibold">
              {items.length === 1 ? '1 more contract needs a shipment sample' : `${items.length} more contracts need a shipment sample`}
            </h3>
            <p className="text-sm text-muted-foreground">
              The PSS also covers {items.length === 1 ? 'this contract' : 'these contracts'}. Each shipment is sampled on its
              own, so each contract gets its own sample and certificate.
            </p>
          </div>
          <ul className="divide-y rounded-[6px] border" data-testid="ss-follow-ups">
            {items.map((item) => (
              <li key={`${item.kind}-${item.id}`} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="text-sm">{item.label}</span>
                <Button
                  type="button"
                  size="sm"
                  variant={item === next ? 'default' : 'outline'}
                  onClick={() => onRegister(item)}
                  aria-label={`Register the shipment sample for ${item.label}`}
                >
                  Register
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between gap-3 border-t pt-4">
          <p className="text-xs text-muted-foreground">
            Done leaves them for later: each can be registered from New Sample.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onDone}>
            Done
          </Button>
        </div>
      </Content>
    </Wrapper>
  )
}
