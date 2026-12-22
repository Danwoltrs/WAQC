'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { pdf } from '@react-pdf/renderer'
import QRCode from 'qrcode'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { PrintPreviewDialog } from '@/components/print/print-preview-dialog'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ThermalCuppingCardDocument,
  ThermalCuppingCardData,
} from '@/components/pdf/thermal-cupping-card'
import { ThermalCuppingCardA4Document } from '@/components/pdf/thermal-cupping-card-a4'
import { LotCardThermalDocument, LotCardA4Document } from '@/components/pdf/lot-card'
import {
  getVisibilitySettings,
  updateVisibilitySetting,
  SampleVisibilitySettings
} from '@/lib/sample-visibility'
import { uniqueSampleIds } from '@/lib/cupping/cva-cards'
import { planCardPrint } from '@/lib/cupping/print-cards'
import { cardQrLink } from '@/lib/cupping/card-qr'
import { tableCount, type CardTable } from '@/lib/cupping/card-table'
import type { GuestCupper } from '@/lib/cupping/roster'
import { sampleIdentifier } from '@/lib/sample-reference'

// Shared by every QR on a card: large enough to scan off a cut card, highest
// error correction so a coffee ring does not kill it.
const QR_OPTIONS = { width: 400, margin: 2, errorCorrectionLevel: 'H' as const }

// What the dialog's sample list calls a lot: its own identifier, never the SAN.
const sampleListName = (sample: Pick<Sample, 'container_nr' | 'ico_number' | 'exporter_sample_number'>) =>
  sampleIdentifier(sample)?.value ?? 'Sample'

// Sample interface (simplified)
interface Sample {
  id: string
  tracking_number: string
  sample_type?: 'pss' | 'ss' | 'type'
  ico_number?: string
  container_nr?: string
  wolthers_contract_nr?: string
  exporter_sample_number?: string | null
  exporter_id?: string
  client_id?: string
  quality_spec_id?: string
  laboratory_id?: string
  origin?: string
  exporter_legacy?: string
  // Relations loaded
  client?: {
    id: string
    company: string
    fantasy_name?: string
  }
  exporter?: {
    id: string
    name: string
    fantasy_name?: string | null
  }
  laboratory?: {
    id: string
    name: string
    code: string
  }
  quality_spec?: {
    id: string
    template_id?: string
    custom_name?: string
    custom_parameters?: any
    template?: {
      id: string
      name: string
      parameters?: any
      methodology?: string // 'cva' = specialty CVA — with Paper forms, prints on the SCA Affective card face
    }
  }
}

interface Cupper {
  id: string
  full_name: string
  email: string
}

interface PrintCuppingCardsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  samples: Sample[]
  assignedCuppers?: Cupper[]
  /** Guests on the roster, passed straight after assignment; else fetched with the cuppers. */
  assignedGuests?: GuestCupper[]
  onSuccess?: () => void
}

export function PrintCuppingCardsDialog({
  open,
  onOpenChange,
  samples,
  assignedCuppers = [],
  assignedGuests = [],
  onSuccess,
}: PrintCuppingCardsDialogProps) {
  const [visibility, setVisibility] = useState<SampleVisibilitySettings>(() => getVisibilitySettings())
  const [numCuppers, setNumCuppers] = useState('5')
  const [outputFormat, setOutputFormat] = useState<'thermal' | 'pdf'>('pdf')
  const [cardLayout, setCardLayout] = useState<'lot' | 'paper'>('lot')
  const [cardData, setCardData] = useState<ThermalCuppingCardData[] | null>(
    null
  )
  const [isGenerating, setIsGenerating] = useState(false)
  const [fullSamples, setFullSamples] = useState<Sample[]>([])
  const [loading, setLoading] = useState(false)
  const [isReadyForDownload, setIsReadyForDownload] = useState(false)
  // Contract siblings of the loaded lab units: the card lists the whole
  // group's contract numbers, but is scored once per physical sample.
  const [siblings, setSiblings] = useState<any[]>([])
  // In-dialog print viewer: cards are rendered to a blob and shown in an iframe
  // for direct printing — they are NOT auto-saved to disk (saving is opt-in).
  const [activeDocIndex, setActiveDocIndex] = useState(0)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  // Reprint support: the preview stays open after printing so a jammed / missed
  // sheet can be re-run without re-selecting. The batch advances to 'analysis'
  // (and stamps cards_printed_at) only on the FIRST confirmed print — never on
  // preview generation.
  const [hasPrinted, setHasPrinted] = useState(false)
  const stageCommittedRef = useRef(false)
  const stageCommitInFlightRef = useRef(false)

  const toggleVisibility = (key: keyof SampleVisibilitySettings) => {
    const newValue = !visibility[key]
    const updated = updateVisibilitySetting(key, newValue)
    setVisibility(updated)
  }

  // Locally resolved cuppers (fetched from session if not passed as prop)
  const [resolvedCuppers, setResolvedCuppers] = useState<Cupper[]>([])
  const [resolvedGuests, setResolvedGuests] = useState<GuestCupper[]>([])
  // Sample details failed to load. There is NO fallback to the rows the page
  // passed in: they carry no quality template, so a specialty lot would print
  // on commodity paper — the fail-open cvaSampleIds exists to stop.
  const [loadError, setLoadError] = useState<string | null>(null)
  // True while the session-cupper fetch is in flight — Print is blocked until it
  // resolves so cupper name cells never print blank due to a race.
  const [cuppersLoading, setCuppersLoading] = useState(false)
  // Lot numbers per table, from the same session fetch. A failed fetch prints
  // the cards without numbers (the QR still opens the lot).
  const [tables, setTables] = useState<Map<string, CardTable>>(new Map())
  const [tablesError, setTablesError] = useState(false)
  const effectiveCuppers = assignedCuppers.length > 0 ? assignedCuppers : resolvedCuppers
  const effectiveGuests = assignedGuests.length > 0 ? assignedGuests : resolvedGuests
  const rosterSize = effectiveCuppers.length + effectiveGuests.length

  // Load full sample data with relations when dialog opens
  useEffect(() => {
    if (open && samples.length > 0 && fullSamples.length === 0) {
      loadFullSampleData()
      // Always ask the session: it gives the lot numbers, and the cuppers when
      // none were passed. Flag loading so Print can't fire before names and
      // numbers resolve (blank name cells).
      setCuppersLoading(true)
      fetchCuppersFromSession()
    } else if (!open) {
      // Reset states when dialog closes
      setCardData(null)
      setFullSamples([])
      setResolvedCuppers([])
      setResolvedGuests([])
      setTables(new Map())
      setTablesError(false)
      setLoadError(null)
      setCuppersLoading(false)
      setIsReadyForDownload(false)
      setActiveDocIndex(0)
      setPreviewUrl(null)
      setPreviewError(null)
      setHasPrinted(false)
      stageCommittedRef.current = false
      stageCommitInFlightRef.current = false
    }
  }, [open, samples.length])

  const loadFullSampleData = async () => {
    setLoading(true)
    try {
      const sampleIds = samples.map((s) => s.id)
      console.log('Loading full sample data for IDs:', sampleIds)

      const response = await fetch('/api/samples/bulk-details', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sample_ids: sampleIds }),
      })

      if (response.ok) {
        const data = await response.json()
        setFullSamples(data.samples || [])
        setSiblings(data.siblings || [])
      } else {
        const errorText = await response.text()
        console.error('Failed to load sample details:', response.status, errorText)
        setLoadError(`Could not load sample details (${response.status}). Close and try again.`)
      }
    } catch (error) {
      console.error('Error loading sample details:', error)
      setLoadError(error instanceof Error ? error.message : 'Could not load sample details.')
    } finally {
      setLoading(false)
    }
  }

  // Fetch cuppers from the cupping session for these samples
  const fetchCuppersFromSession = async () => {
    try {
      const params = new URLSearchParams()
      samples.forEach(s => params.append('sample_ids', s.id))
      const response = await fetch(`/api/cupping/session-cuppers?${params}`)
      if (response.ok) {
        const data = await response.json()
        if (data.cuppers && data.cuppers.length > 0) {
          setResolvedCuppers(data.cuppers)
        }
        setResolvedGuests(Array.isArray(data.guests) ? data.guests : [])
        setTables(new Map(Object.entries((data.tables ?? {}) as Record<string, CardTable>)))
        setTablesError(!!data.tables_error)
      } else {
        setTablesError(true)
      }
    } catch (error) {
      console.error('Error fetching cuppers from session:', error)
      setTablesError(true)
    } finally {
      setCuppersLoading(false)
    }
  }

  // Move samples to cupping stage and mark as roasted (for PSS/SS/Type samples)
  const updateSampleStatuses = async (sampleIds: string[]) => {
    try {
      console.log('🔄 Moving samples to cupping stage:', sampleIds)

      const response = await fetch('/api/samples/bulk/move-to-cupping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sample_ids: sampleIds }),
      })

      console.log('📡 Response status:', response.status, response.statusText)

      if (!response.ok) {
        const errorData = await response.json()
        console.error('❌ Failed to move samples to cupping:', errorData)

        // Handle partial success (207 status)
        if (response.status === 207) {
          console.warn('⚠️ Some samples failed to update:', errorData.failures)
          alert(`Warning: ${errorData.failures?.length || 0} samples failed to update. Check console for details.`)
          return false
        }

        alert(`Failed to update sample status: ${errorData.error || 'Unknown error'}`)
        return false
      }

      const data = await response.json()
      console.log('✅ Successfully moved samples to analysis stage:', data)
      console.log('📊 Results:', data.results)

      return true
    } catch (error) {
      console.error('❌ Error moving samples to cupping stage:', error)
      alert(`Error updating sample status: ${error instanceof Error ? error.message : 'Unknown error'}`)
      return false
    }
  }

  // Generate QR codes and prepare card data
  const generateCards = async () => {
    setIsGenerating(true)
    setIsReadyForDownload(false)
    setCardData(null) // Clear previous card data

    try {
      const cards: ThermalCuppingCardData[] = []

      // Use fullSamples which have all relations loaded
      const samplesToUse = fullSamples

      console.log('Generating cards for samples:', samplesToUse.length)

      for (const sample of samplesToUse) {
        try {
          // Get quality template attributes
          const template = sample.quality_spec?.template
          const customParams = sample.quality_spec?.custom_parameters || {}
          const templateParams = template?.parameters || {}

          // Extract cupping attributes with abbreviations from template
          let cuppingAttributes = []

          // Strategy 1: Check custom_parameters.cupping_attributes (new format with abbreviations)
          if (customParams.cupping_attributes && Array.isArray(customParams.cupping_attributes)) {
            cuppingAttributes = customParams.cupping_attributes
          }
          // Strategy 2: Check template.parameters.cupping_attributes (new format with abbreviations)
          else if (templateParams.cupping_attributes && Array.isArray(templateParams.cupping_attributes)) {
            cuppingAttributes = templateParams.cupping_attributes
          }
          // Strategy 3: Check for attributes array directly (legacy format - just strings)
          else if (customParams.attributes && Array.isArray(customParams.attributes)) {
            cuppingAttributes = customParams.attributes.map((attr: any) =>
              typeof attr === 'string' ? { attribute: attr } : attr
            )
          }
          else if (templateParams.attributes && Array.isArray(templateParams.attributes)) {
            cuppingAttributes = templateParams.attributes.map((attr: any) =>
              typeof attr === 'string' ? { attribute: attr } : attr
            )
          }
          // Strategy 4: Parse from methodology-specific parameters
          else if (templateParams.scaa_attributes || templateParams.sca_attributes) {
            const attrs = templateParams.scaa_attributes || templateParams.sca_attributes
            cuppingAttributes = Array.isArray(attrs) ? attrs.map((attr: any) =>
              typeof attr === 'string' ? { attribute: attr } : attr
            ) : []
          }
          // Fallback: Default SCA attributes
          else {
            cuppingAttributes = [
              { attribute: 'Frag' },
              { attribute: 'Arom' },
              { attribute: 'Body' },
              { attribute: 'Acid' },
              { attribute: 'Swet' },
              { attribute: 'Bal' },
              { attribute: 'Fin' },
            ]
          }

          // Build attributes array with user-defined abbreviations
          const attributes = cuppingAttributes.map((attr: any) => {
            if (typeof attr === 'string') {
              return { name: attr, abbreviation: undefined }
            }
            return {
              name: attr.attribute || attr.name || 'Unknown',
              abbreviation: attr.abbreviation || undefined
            }
          })

          // The QR opens the lot on a phone; the scanner reads the same link.
          const templateId = template?.id || ''
          const qrContent = cardQrLink(sample.id, process.env.NEXT_PUBLIC_SITE_URL || window.location.origin)
          const qrCodeDataUrl = await QRCode.toDataURL(qrContent, QR_OPTIONS)

          // The other contracts this physical sample covers
          const siblingContractNrs = siblings
            .filter(sib => sib.lab_source_sample_id === sample.id)
            .map(sib => sib.wolthers_contract_nr)
            .filter((nr): nr is string => !!nr && nr !== sample.wolthers_contract_nr)

          // Format print date as DD MMM YYYY
          const now = new Date()
          const printDate = now.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }).toUpperCase()

          const cardData = {
            sample_id: sample.id,
            // The lot's own identifier, never the SAN lab number.
            sample_number: sampleIdentifier(sample)?.value ?? '',
            tracking_number: '',
            sample_type: sample.sample_type,
            ico_number: sample.ico_number,
            container_nr: sample.container_nr,
            wolthers_contract_nr: sample.wolthers_contract_nr,
            sibling_contract_nrs: siblingContractNrs.length > 0 ? siblingContractNrs : undefined,
            print_date: printDate,
            exporter_sample_number: sample.exporter_sample_number,
            quality_name: sample.quality_spec?.custom_name || template?.name,
            buyer_name: sample.client?.fantasy_name || sample.client?.company,
            exporter_name: sample.exporter?.fantasy_name || sample.exporter?.name || sample.exporter_legacy,
            lab_name: sample.laboratory?.name,
            template_name: template?.name || 'Standard',
            template_scale_info:
              customParams.scale_info || templateParams.scale_info || '1-8, 0.25',
            attributes,
            // Commodity card rows: staff first names, then guests as typed
            num_cuppers: rosterSize > 0 ? rosterSize : parseInt(numCuppers),
            cuppers: rosterSize > 0
              ? [...effectiveCuppers.map(c => c.full_name.split(' ')[0]), ...effectiveGuests.map(g => g.name)]
              : undefined,
            qr_code: qrCodeDataUrl,
            template_id: templateId || undefined,
            lot_number: tables.get(sample.id)?.number,
            is_cva: template?.methodology === 'cva',
            // logo_url: '/logo.png', // Add if you have a logo
          }

          cards.push(cardData)

          // Contract siblings share this physical sample and are cupped once with it —
          // one card, listing every contract. SS duplicates are separate physical
          // samples and each gets its own card via the outer loop.
        } catch (sampleError) {
          console.error(`Error generating card for sample ${sample.id}:`, sampleError)
          // Continue with other samples even if one fails
        }
      }

      if (cards.length === 0) {
        throw new Error('No cards were generated successfully')
      }

      // One slim card per lot, or with Paper forms the full cards (one Affective
      // form per cupper per specialty lot). Every card keeps the lot link QR.
      const plan = planCardPrint(
        cards,
        tables,
        { cuppers: effectiveCuppers.map(c => ({ id: c.id, full_name: c.full_name })), guests: effectiveGuests },
        { paperForms: visibility.paperForms, blankCopies: parseInt(numCuppers) },
      )
      setCardLayout(plan.layout)
      const finalCards = plan.cards

      setCardData(finalCards)

      // NOTE: sample stage is deliberately NOT advanced here. Generating the
      // preview must be side-effect free so a jam/cancel before printing leaves
      // the batch untouched. The stage move + cards_printed_at stamp happen on
      // the first confirmed print (see handlePrinted).
      setIsReadyForDownload(true)
      console.log('✅ Cards generated successfully:', cards.length)
    } catch (error) {
      console.error('❌ Error generating cards:', error)
      setCardData(null)
      setIsReadyForDownload(false)

      // Show error to user
      alert(`Failed to generate cupping cards: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsGenerating(false)
    }
  }

  // Handle print button click
  const handlePrint = () => {
    // Ensure we have full sample data AND resolved cuppers before generating,
    // otherwise cupper name cells can print blank (session resolution is async).
    if (loading || cuppersLoading || loadError || fullSamples.length === 0) {
      console.warn('Cannot generate cards: sample/cupper data still loading')
      return
    }
    setIsReadyForDownload(false)
    generateCards()
  }

  // Whether the selection contains CVA (specialty) samples. By default each
  // prints one slim card like any lot; with Paper forms, one SCA Affective card
  // per cupper, inside the same document as the rest.
  const cvaSampleCount = useMemo(
    () => fullSamples.filter(s => s.quality_spec?.template?.methodology === 'cva').length,
    [fullSamples]
  )
  const copiesPerSpecialtyLot = rosterSize > 0 ? rosterSize : parseInt(numCuppers)
  const specialtyCardCount = cvaSampleCount * copiesPerSpecialtyLot
  const predictedCardCount = visibility.paperForms
    ? fullSamples.length - cvaSampleCount + specialtyCardCount
    : fullSamples.length

  // Memoize the PDF documents to prevent constant regeneration.
  const documents = useMemo(() => {
    if (!isReadyForDownload || !cardData || cardData.length === 0) {
      return []
    }

    // One document, so a mixed batch prints and cuts as one stack: slim cards,
    // one per lot, by default; with Paper forms the full cards, where each
    // specialty lot rides inside as Affective card faces, one per cupper.
    const dateStamp = new Date().toISOString().split('T')[0]
    const docs: { key: string; fileName: string; count: number; label: string; document: React.ReactElement<any> }[] = [
      {
        key: 'cards',
        fileName: `cupping-cards-${outputFormat}-${dateStamp}.pdf`,
        count: cardData.length,
        label: `${cardData.length} Card${cardData.length !== 1 ? 's' : ''}`,
        document:
          cardLayout === 'lot' ? (
            outputFormat === 'thermal' ? (
              <LotCardThermalDocument
                cards={cardData}
                show_quality={visibility.showQuality}
                show_buyer={visibility.showBuyer}
                show_supplier={visibility.showSupplier}
                show_exporter={visibility.showExporter}
              />
            ) : (
              <LotCardA4Document
                cards={cardData}
                show_quality={visibility.showQuality}
                show_buyer={visibility.showBuyer}
                show_supplier={visibility.showSupplier}
                show_exporter={visibility.showExporter}
              />
            )
          ) : outputFormat === 'thermal' ? (
            <ThermalCuppingCardDocument
              cards={cardData}
              show_quality={visibility.showQuality}
              show_buyer={visibility.showBuyer}
              show_supplier={visibility.showSupplier}
              show_exporter={visibility.showExporter}
            />
          ) : (
            <ThermalCuppingCardA4Document
              cards={cardData}
              show_quality={visibility.showQuality}
              show_buyer={visibility.showBuyer}
              show_supplier={visibility.showSupplier}
              show_exporter={visibility.showExporter}
            />
          ),
      },
    ]
    return docs
  }, [isReadyForDownload, cardData, cardLayout, outputFormat, visibility.showQuality, visibility.showBuyer, visibility.showSupplier, visibility.showExporter])

  // Once cards are generated we switch the dialog into a print-preview viewer.
  const showPreview = isReadyForDownload && documents.length > 0
  const activeDoc = documents[activeDocIndex] ?? documents[0]

  // The document names itself by output format so two formats saved on the same day do not collide.
  const activeDocFileName =
    activeDoc?.fileName || `cupping-cards-${new Date().toISOString().split('T')[0]}.pdf`

  // Render the active document to a blob URL for the iframe preview (and for the
  // optional "Save PDF" link). Nothing is downloaded automatically.
  useEffect(() => {
    if (!showPreview || !activeDoc) {
      setPreviewUrl(null)
      return
    }
    let cancelled = false
    let createdUrl: string | null = null
    setPreviewLoading(true)
    setPreviewError(null)
    setPreviewUrl(null)
    pdf(activeDoc.document)
      .toBlob()
      .then((blob) => {
        if (cancelled) return
        createdUrl = URL.createObjectURL(blob)
        setPreviewUrl(createdUrl)
        setPreviewLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        console.error('Failed to render cupping card preview:', err)
        setPreviewError(err instanceof Error ? err.message : 'Unknown error')
        setPreviewLoading(false)
      })
    return () => {
      cancelled = true
      if (createdUrl) URL.revokeObjectURL(createdUrl)
    }
  }, [showPreview, activeDoc])

  // Runs after the shell has opened the browser print dialog. Never runs on
  // Save, so saving a card to check it cannot advance the batch's stage.
  const handlePrinted = () => {
    setHasPrinted(true)

    // Advance the batch to 'analysis' + stamp cards_printed_at on the FIRST
    // confirmed print, fire-and-forget. The in-flight ref guards a rapid
    // double-click from firing two commits; a failed commit is retried on the
    // next print (stageCommittedRef only flips on success).
    if (
      !stageCommittedRef.current &&
      !stageCommitInFlightRef.current &&
      cardData &&
      cardData.length > 0
    ) {
      stageCommitInFlightRef.current = true
      // Per sample, not per card: with Paper forms a specialty lot yields one
      // card per cupper.
      const ids = uniqueSampleIds(cardData)
      updateSampleStatuses(ids)
        .then(ok => {
          if (ok) stageCommittedRef.current = true
        })
        .finally(() => {
          stageCommitInFlightRef.current = false
        })
    }
  }

  // Close the dialog; refresh the parent list if the batch was printed (its stage
  // advanced, so the list must reflect the move). hasPrinted is set synchronously
  // on print, so this is reliable even though the commit itself is fire-and-forget.
  const handleOpenChange = (next: boolean) => {
    if (!next && hasPrinted) {
      onSuccess?.()
    }
    onOpenChange(next)
  }

  return (
    <>
    <Dialog open={open && !showPreview} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Print Cupping Cards</DialogTitle>
          <DialogDescription>
            {`Configure and print cupping cards for ${samples.length} sample${samples.length !== 1 ? 's' : ''}`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Selected Samples Preview */}
          <div className="space-y-2">
            <Label className="text-sm font-semibold">
              Selected Samples: {samples.length}
            </Label>
            {loading ? (
              <div className="rounded-md border p-3 text-sm text-center text-muted-foreground">
                Loading sample details...
              </div>
            ) : fullSamples.length > 0 ? (
              <div className="max-h-[120px] overflow-y-auto rounded-md border p-3 text-sm">
                {fullSamples.map((sample) => (
                  <div
                    key={sample.id}
                    className="flex items-center justify-between border-b border-border/50 py-1 last:border-0"
                  >
                    <span className="font-medium">
                      {sampleListName(sample)}
                      {sample.quality_spec?.template?.methodology === 'cva' && (
                        <span className="ml-2 inline-flex items-center rounded-full bg-foreground/10 px-1.5 py-0.5 text-[10px] font-semibold text-foreground">
                          CVA
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {sample.client?.company || 'No client'} |{' '}
                      {sample.quality_spec?.template?.name || 'No template'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="max-h-[120px] overflow-y-auto rounded-md border p-3 text-sm">
                {samples.map((sample) => (
                  <div
                    key={sample.id}
                    className="flex items-center justify-between border-b border-border/50 py-1 last:border-0"
                  >
                    <span className="font-medium">{sampleListName(sample)}</span>
                    <span className="text-xs text-muted-foreground">
                      Loading...
                    </span>
                  </div>
                ))}
              </div>
            )}
            {loadError && (
              <p className="text-sm text-destructive">{loadError}</p>
            )}
          </div>

          {/* Card Information Options */}
          <div className="space-y-4 rounded-md border p-4">
            <Label className="text-sm font-semibold">Card Information</Label>
            <div className="space-y-3">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="show-quality"
                  checked={visibility.showQuality}
                  disabled={isReadyForDownload}
                  onCheckedChange={() => toggleVisibility('showQuality')}
                />
                <label
                  htmlFor="show-quality"
                  className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                >
                  Show Quality Name
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="show-buyer"
                  checked={visibility.showBuyer}
                  disabled={isReadyForDownload}
                  onCheckedChange={() => toggleVisibility('showBuyer')}
                />
                <label
                  htmlFor="show-buyer"
                  className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                >
                  Show Importer/Client
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="show-supplier"
                  checked={visibility.showSupplier}
                  disabled={isReadyForDownload}
                  onCheckedChange={() => toggleVisibility('showSupplier')}
                />
                <label
                  htmlFor="show-supplier"
                  className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                >
                  Show Supplier
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="show-exporter"
                  checked={visibility.showExporter}
                  disabled={isReadyForDownload}
                  onCheckedChange={() => toggleVisibility('showExporter')}
                />
                <label
                  htmlFor="show-exporter"
                  className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                >
                  Show Exporter
                </label>
              </div>
            </div>
          </div>

          {/* Number of Cuppers - Only show if no cuppers are assigned */}
          {visibility.paperForms && rosterSize === 0 && (
            <div className="space-y-2">
              {!cuppersLoading && (
                <p className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  No cuppers are assigned to these samples — the name cells will
                  print blank for handwriting. Assign cuppers first if you want
                  names pre-filled.
                </p>
              )}
              <Label htmlFor="num-cuppers">Number of Cuppers (Rows on card)</Label>
              <Select value={numCuppers} onValueChange={setNumCuppers} disabled={isReadyForDownload}>
                <SelectTrigger id="num-cuppers" disabled={isReadyForDownload}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="3">3 Cuppers</SelectItem>
                  <SelectItem value="4">4 Cuppers</SelectItem>
                  <SelectItem value="5">5 Cuppers</SelectItem>
                  <SelectItem value="6">6 Cuppers</SelectItem>
                  <SelectItem value="7">7 Cuppers</SelectItem>
                  <SelectItem value="8">8 Cuppers</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Show assigned cuppers summary */}
          {visibility.paperForms && rosterSize > 0 && (
            <div className="space-y-2">
              <Label className="text-sm font-semibold">
                Assigned Cuppers: {rosterSize}
              </Label>
              <div className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  {effectiveCuppers.map((cupper, index) => (
                    <span
                      key={cupper.id}
                      className="inline-flex items-center rounded-full bg-foreground/10 px-2.5 py-0.5 text-xs font-medium text-foreground"
                    >
                      {cupper.full_name.split(' ')[0]}
                    </span>
                  ))}
                  {effectiveGuests.map((guest) => (
                    <span
                      key={guest.id}
                      className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
                    >
                      {guest.name} (guest)
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Paper forms: today's full cards, one Affective form per cupper for specialty lots */}
          <div className="space-y-2 rounded-md border bg-muted/40 p-3">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="paper-forms"
                checked={visibility.paperForms}
                disabled={isReadyForDownload}
                onCheckedChange={() => toggleVisibility('paperForms')}
              />
              <label
                htmlFor="paper-forms"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
              >
                Paper forms
              </label>
            </div>
            {visibility.paperForms && cvaSampleCount > 0 && (
              <p className="text-sm text-muted-foreground">
                {`${cvaSampleCount} specialty lot${cvaSampleCount !== 1 ? 's' : ''} print${cvaSampleCount === 1 ? 's' : ''} as SCA Affective cards, one per cupper — ${specialtyCardCount} card${specialtyCardCount !== 1 ? 's' : ''}.`}
              </p>
            )}
          </div>

          {/* Output Format (classic cards only) */}
          <div className="space-y-2">
            <Label>Output Format</Label>
            <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="thermal"
                  name="output"
                  value="thermal"
                  checked={outputFormat === 'thermal'}
                  disabled={isReadyForDownload}
                  onChange={(e) =>
                    setOutputFormat(e.target.value as 'thermal' | 'pdf')
                  }
                  className="h-4 w-4"
                />
                <label htmlFor="thermal" className="text-sm">
                  Thermal Printer
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="radio"
                  id="pdf"
                  name="output"
                  value="pdf"
                  checked={outputFormat === 'pdf'}
                  disabled={isReadyForDownload}
                  onChange={(e) =>
                    setOutputFormat(e.target.value as 'thermal' | 'pdf')
                  }
                  className="h-4 w-4"
                />
                <label htmlFor="pdf" className="text-sm">
                  PDF (Letter size)
                </label>
              </div>
            </div>
          </div>
        </div>

        {(tablesError || tableCount(tables, samples.map(s => s.id)) > 1) && (
          <div className="space-y-1 text-xs text-muted-foreground">
            {tableCount(tables, samples.map(s => s.id)) > 1 && (
              <p>
                These cards come from {tableCount(tables, samples.map(s => s.id))} cupping tables; each table is numbered from its own 1.
              </p>
            )}
            {tablesError && (
              <p>Lot numbers could not be loaded. These cards print without them; each QR still opens its lot.</p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handlePrint} disabled={isGenerating || loading || cuppersLoading || !!loadError}>
            {loading
              ? 'Loading...'
              : cuppersLoading
              ? 'Loading cuppers…'
              : isGenerating
              ? 'Generating...'
              : `Print ${predictedCardCount} Card${predictedCardCount !== 1 ? 's' : ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

      <PrintPreviewDialog
        open={open && showPreview}
        onOpenChange={(next) => { if (!next) handleOpenChange(false) }}
        title="Print cupping cards"
        subtitle={`${cardData?.length ?? 0} card${(cardData?.length ?? 0) !== 1 ? 's' : ''} — review, then print. Saving is optional.`}
        pdfUrl={previewUrl}
        loading={previewLoading}
        error={previewError}
        saveFileName={activeDocFileName}
        headerExtra={
          documents.length > 1 ? (
            <div className="flex items-center gap-2">
              {documents.map((doc, i) => (
                <button
                  key={doc.key}
                  type="button"
                  onClick={() => setActiveDocIndex(i)}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                    i === activeDocIndex
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:bg-accent'
                  )}
                >
                  {doc.label}
                </button>
              ))}
            </div>
          ) : undefined
        }
        onPrinted={handlePrinted}
      />
    </>
  )
}
