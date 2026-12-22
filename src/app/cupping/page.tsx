'use client'

import { useState, useEffect, useRef, useCallback, useMemo, Suspense, Component, ErrorInfo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { MainLayout } from '@/components/layout/main-layout'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Save, Eye, EyeOff, Coffee, ChevronDown, BarChart3, Camera, FileDown, Pencil, Check, Smartphone } from 'lucide-react'
import { SampleTabsNavigation, SampleTabItem } from '@/components/samples/sample-tabs-navigation'
import { useToast } from '@/hooks/use-toast'
import { AttributeWithScale, STANDARD_CUPPING_TEMPLATE } from '@/types/cupping-templates'
import { AttributeScaleType, scoreStep, validateScoreAgainstRule } from '@/types/attribute-scales'
import { DECIMAL_TYPING, parseDecimal } from '@/lib/decimal-input'
import { ScoreSheet } from '@/components/cupping/score-sheet'
import {
  SampleVisibilitySettings,
  getVisibilitySettings,
  updateVisibilitySetting
} from '@/lib/sample-visibility'
import { TaintFaultDefect, evaluateDefectAgainstRules } from '@/types/taint-fault-configuration'
import { AttributeSpiderChart } from '@/components/cupping/commodity/attribute-spider-chart'
import { CuppingDefectsPanel } from '@/components/cupping/commodity/cupping-defects-panel'
import { SensoryCardRow } from '@/components/cupping/commodity/sensory-card-row'
import { useSensoryCard } from '@/components/cupping/commodity/use-sensory-card'
import { usePhoneView } from '@/components/cupping/phone/use-phone-view'
import { LabPhoneView } from '@/components/cupping/phone/lab-phone-view'
import { buildLabCardStore, withServerRow } from '@/components/cupping/phone/lab-card-store'
import { useScanLot } from '@/components/cupping/phone/use-scan-lot'
import type { CardTable } from '@/lib/cupping/card-table'
import { removeLocalCard } from '@/components/cupping/phone/local-card'
import type { ScoreLock } from '@/lib/cupping/score-lock'
import { CuppingReports } from '@/components/cupping/cupping-reports'
import { CuppingValidationModal } from '@/components/cupping/cupping-validation-modal'
import { OCRValidationDialog } from '@/components/cupping/ocr-validation-dialog'
import { CertificateEditDialog } from '@/components/cupping/certificate-edit-dialog'
import { supabase } from '@/lib/supabase'
import { sampleShortName } from '@/lib/sample-reference'
import {
  type CuppingAttribute,
  type CuppingDefect,
  type CuppingData,
  classifyDefectAsTaint,
  parseSavedDefects,
  computerDefectBuckets,
  buildScoreBody,
  specHint,
  isFlavorAttribute,
  FLAVOR_DESCRIPTORS,
} from '@/lib/cupping/lab-card'

// Helper function to check if dark mode is active
function isDarkMode(): boolean {
  if (typeof window === 'undefined') return false
  return document.documentElement.classList.contains('dark')
}

interface Sample {
  id: string
  card_table?: CardTable | null
  tracking_number: string
  client_id?: string
  supplier?: {
    company: string
  }
  exporter_legacy?: string
  origin?: string
  sample_type: 'type' | 'pss' | 'ss' | 'specialty'
  ico_number?: string
  container_nr?: string
  exporter_sample_number?: string
  offer_number?: string
  has_user_score?: boolean
  score_lock?: ScoreLock | null
  client?: {
    id: string
    company: string
  }
  quality_spec_id?: string
  quality_spec?: {
    id: string
    template_id: string
    cups_per_sample?: number
    custom_parameters?: any
    template?: {
      id: string
      name_en?: string
      parameters?: any
    }
  }
}

interface ClientQuality {
  id: string
  custom_name?: string
  template_id: string
  cups_per_sample?: number
}

// Helper component to handle URL search params with Suspense
function ScanDialogTrigger({ onTrigger, loading }: { onTrigger: () => void; loading: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()

  useEffect(() => {
    if (searchParams.get('scan') === 'true' && !loading) {
      onTrigger()
      // Clean up URL parameter
      router.replace('/cupping')
    }
  }, [searchParams, loading, router, onTrigger])

  return null
}

function CuppingPageContent() {
  const router = useRouter()
  const { toast } = useToast()
  const view = usePhoneView()

  const [samples, setSamples] = useState<Sample[]>([])
  // Lots whose phone card was weighed against this load: the phone view restores once per load, not per mount
  const reconciledLots = useRef<Set<string>>(new Set())
  // Lots whose comments the cupper wrote on the phone this load: only those send cupping_comments
  const commentsTouched = useRef<Set<string>>(new Set())
  const [activeSampleId, setActiveSampleId] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  useScanLot({
    samples, loading, failed: loadFailed, phone: view.phone, setActiveId: setActiveSampleId,
    onMissing: () => toast({ title: "This lot isn't in your cupping list.", description: 'It may be finished, or not assigned to you.' }),
  })
  const [saving, setSaving] = useState(false)
  const [activeView, setActiveView] = useState<'cupping' | 'reports'>('cupping')
  const [theme, setTheme] = useState<'light' | 'dark'>(() => isDarkMode() ? 'dark' : 'light')

  // User permission state
  const [userProfile, setUserProfile] = useState<{
    id: string
    is_cupper: boolean
    is_q_grader: boolean
    is_master_cupper: boolean
    laboratory_id: string
  } | null>(null)
  const [specialtySessionId, setSpecialtySessionId] = useState<string | null>(null)
  const [assignmentStats, setAssignmentStats] = useState<{
    total_assigned: number
    pending: number
    scored: number
  } | null>(null)

  // Visibility settings
  const [visibility, setVisibility] = useState<SampleVisibilitySettings>(() => getVisibilitySettings())

  // Validation modal state
  const [validationModalOpen, setValidationModalOpen] = useState(false)
  const [validationSampleId, setValidationSampleId] = useState<string | null>(null)

  // Scan cards dialog state
  const [scanDialogOpen, setScanDialogOpen] = useState(false)
  const [isProcessingOCR, setIsProcessingOCR] = useState(false)
  const [ocrValidationOpen, setOcrValidationOpen] = useState(false)
  const [extractedCards, setExtractedCards] = useState<any[]>([])
  const [processingProgress, setProcessingProgress] = useState({ current: 0, total: 0 })

  // Certificate generation state
  const [generatingCertificate, setGeneratingCertificate] = useState(false)
  const [editCertificateOpen, setEditCertificateOpen] = useState(false)

  // Track samples that have been validated in this session
  const [finalizedSamples, setFinalizedSamples] = useState<Set<string>>(new Set())

  // Watch for theme changes
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setTheme(isDarkMode() ? 'dark' : 'light')
    })

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class']
    })

    return () => observer.disconnect()
  }, [])

  // Cupping data for all samples
  const [cuppingDataMap, setCuppingDataMap] = useState<Map<string, CuppingData>>(new Map())

  // Template attributes and defects per sample
  const [attributesMap, setAttributesMap] = useState<Map<string, AttributeWithScale[]>>(new Map())
  const [availableDefectsMap, setAvailableDefectsMap] = useState<Map<string, string[]>>(new Map())
  const [defectConfigsMap, setDefectConfigsMap] = useState<Map<string, Map<string, TaintFaultDefect>>>(new Map())
  const [cupsPerSampleMap, setCupsPerSampleMap] = useState<Map<string, number>>(new Map())

  // Sensory notes + profile answer per sample (config from the server)
  const sensoryCard = useSensoryCard()

  // Cupping comments per sample
  const [cuppingCommentsMap, setCuppingCommentsMap] = useState<Map<string, string>>(new Map())

  // Flavor descriptor per sample (for general cupping Flavor attribute)
  const [flavorDescriptorMap, setFlavorDescriptorMap] = useState<Map<string, string>>(new Map())

  // Track raw input text while user is actively typing (allows "4." intermediate states)
  const [rawInputMap, setRawInputMap] = useState<Map<string, string>>(new Map())

  // Attribute open in the slide-up score sheet (index into the active sample's attributes)
  const [sheetIndex, setSheetIndex] = useState<number | null>(null)
  useEffect(() => setSheetIndex(null), [activeSampleId])

  // Sample tab scrolling

  // Client quality per sample
  const [clientQualityMap, setClientQualityMap] = useState<Map<string, ClientQuality>>(new Map())

  // Defect modal state
  const [defectModalOpen, setDefectModalOpen] = useState<string | null>(null) // defect name when open
  const [modalIntensity, setModalIntensity] = useState<number>(1) // single intensity applied to all affected cups
  const [modalCups, setModalCups] = useState<number>(1) // number of cups affected by this defect

  // Read the active taint/fault acceptance rules for a sample.
  const getTaintFaultRules = (sampleId: string) => {
    const sample = samples.find(s => s.id === sampleId)
    const customParams = sample?.quality_spec?.custom_parameters
    const templateParams = sample?.quality_spec?.template?.parameters
    const config = customParams?.taint_fault_configuration || templateParams?.taint_fault_configuration
    return config?.rules
  }

  // Validate an individual defect against the spec, based on its taint/fault
  // classification (intensity vs the defect's taint threshold) — NOT cup count.
  // Cup count records spread and feeds the deduction; aggregate count limits
  // (max taints/faults) are enforced separately in validateCuppingDefects.
  const isDefectOutOfSpec = (sampleId: string, defect: CuppingDefect): { outOfSpec: boolean; reason: string } => {
    const rules = getTaintFaultRules(sampleId)
    const evaluation = evaluateDefectAgainstRules(rules, defect.is_taint)

    if (evaluation.outOfSpec) {
      const detail = defect.is_taint
        ? evaluation.reason
        : evaluation.reason.replace('fault-level intensity', `fault-level intensity (${defect.intensity})`)
      return { outOfSpec: true, reason: `${defect.name}: ${detail}` }
    }

    return { outOfSpec: false, reason: '' }
  }

  const validateCuppingDefects = (sampleId: string): { valid: boolean; errors: string[] } => {
    const cuppingData = cuppingDataMap.get(sampleId)
    const sample = samples.find(s => s.id === sampleId)

    if (!cuppingData || !sample) {
      return { valid: true, errors: [] }
    }

    const errors: string[] = []

    // Check individual defect tolerances
    cuppingData.defects.forEach(defect => {
      const validation = isDefectOutOfSpec(sampleId, defect)
      if (validation.outOfSpec) {
        errors.push(validation.reason)
      }
    })

    // Also check total taint/fault count thresholds if configured. Counts are
    // by distinct defect entry (type), not by cups — one defect across many cups
    // is one taint/fault.
    const rules = getTaintFaultRules(sampleId)
    if (rules && (rules.max_taints != null || rules.max_faults != null)) {
      const maxTaints = rules.max_taints
      const maxFaults = rules.max_faults

      const taintCount = cuppingData.defects.filter(d => d.is_taint).length
      const faultCount = cuppingData.defects.filter(d => !d.is_taint).length

      if (maxTaints != null && taintCount > maxTaints) {
        errors.push(`Total taints exceed maximum: ${taintCount}/${maxTaints} allowed`)
      }
      if (maxFaults != null && faultCount > maxFaults) {
        errors.push(`Total faults exceed maximum: ${faultCount}/${maxFaults} allowed`)
      }
    }

    return { valid: errors.length === 0, errors }
  }

  // Get overall compliance status for a sample
  const getCuppingComplianceStatus = (sampleId: string): {
    status: 'pass' | 'fail' | 'pending';
    errors: string[];
  } => {
    const sample = samples.find(s => s.id === sampleId)
    if (!sample) {
      return { status: 'pending', errors: [] }
    }

    const cuppingData = cuppingDataMap.get(sampleId)
    const attributes: AttributeWithScale[] = attributesMap.get(sampleId) || []

    // Check if any data has been entered
    const hasAttributeData = cuppingData && cuppingData.attributes.some(a => a.value !== null)
    const hasDefectData = cuppingData && cuppingData.defects.length > 0

    if (!hasAttributeData && !hasDefectData) {
      return { status: 'pending', errors: [] }
    }

    // Validate attributes against validation rules
    const attributeErrors: string[] = []
    if (cuppingData) {
      cuppingData.attributes.forEach(a => {
        const attr = attributes.find(attr => attr.attribute === a.attribute)
        if (a.value && attr?.validation_rule) {
          const validation = validateScoreAgainstRule(a.value, attr.validation_rule)
          if (!validation.valid) {
            attributeErrors.push(`${a.attribute}: ${validation.error}`)
          }
        }
      })
    }

    // Validate defects
    const defectValidation = validateCuppingDefects(sampleId)

    const allErrors = [...attributeErrors, ...defectValidation.errors]

    if (allErrors.length === 0) {
      return { status: 'pass', errors: [] }
    } else {
      return { status: 'fail', errors: allErrors }
    }
  }

  // Build sample tab items for the shared navigation component
  const cuppingSampleTabItems: SampleTabItem[] = useMemo(() => {
    return samples.map(sample => {
      const cuppingData = cuppingDataMap.get(sample.id)
      const hasData = cuppingData && (
        cuppingData.attributes.some(a => a.value !== null) ||
        cuppingData.defects.length > 0
      )

      let status: SampleTabItem['status'] = 'none'
      // A type sample is measured against its quality like any lot: the tab
      // shows in range or out of range. Without a quality nothing is out.
      if (hasData) {
        const compliance = getCuppingComplianceStatus(sample.id)
        if (compliance.status === 'fail') {
          status = 'fail'
        } else if (compliance.status === 'pass') {
          status = 'pass'
        } else {
          status = 'in-progress'
        }
      }

      return {
        id: sample.id,
        // The lot's own number, never the SAN lab number.
        label: sampleShortName(sample) ?? 'Sample',
        sublabel: sample.sample_type === 'ss' && sample.container_nr
          ? sample.container_nr
          : sample.sample_type || 'sample',
        status,
      }
    })
  }, [samples, cuppingDataMap, getCuppingComplianceStatus])

  useEffect(() => {
    loadSamples()
  }, [])

  // Ctrl+S / Cmd+S keyboard shortcut to save
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (view.phone) return
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        handleSaveCurrent()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeSampleId, cuppingDataMap, saving, view.phone])

  const toggleVisibility = (key: keyof SampleVisibilitySettings) => {
    const newValue = !visibility[key]
    const updated = updateVisibilitySetting(key, newValue)
    setVisibility(updated)
  }

  const loadSamples = async () => {
    try {
      setLoading(true)
      // Load samples assigned to the current user through cupping sessions
      const response = await fetch('/api/cupping/my-samples?include_completed=true')
      const data = await response.json()
      setLoadFailed(!response.ok)

      if (response.ok) {
        if (data.user_profile) {
          setUserProfile(data.user_profile)
        }
        setSpecialtySessionId(data.specialty_session_id ?? null)
        if (data.stats) {
          setAssignmentStats(data.stats)
        }

        if (data.samples && data.samples.length > 0) {
          const samples: Sample[] = data.samples
          setSamples(samples)
          // Keep the cupper where they were. A blind jump to samples[0] on every
          // refetch would throw them off the lot they are mid-way through
          // whenever anything else reloaded the queue.
          setActiveSampleId(prev =>
            prev && samples.some(s => s.id === prev) ? prev : samples[0].id
          )

          const sampleIds = samples.map((s: Sample) => s.id)

          // Fetch all assessments + cupping scores in one bulk call (parallel with config init)
          void sensoryCard.fetchConfigs(sampleIds) // off the critical path
          const bulkResponse = await fetch('/api/cupping/my-samples/bulk-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sample_ids: sampleIds })
          })
          const bulkData = bulkResponse.ok
            ? await bulkResponse.json()
            : { assessments: {}, cupping_scores: {}, certificates: {} }

          // Seed the "Generate Certificate" affordance from the certificates
          // that actually exist, not from whether Finalize was clicked in this
          // browser tab — that state was lost on every reload, which is why the
          // button vanished after finalizing.
          setFinalizedSamples(new Set(Object.keys(bulkData.certificates ?? {})))
          sensoryCard.seedValues(sampleIds, bulkData.cupping_scores ?? {})

          // Initialize all maps
          const newCuppingMap = new Map<string, CuppingData>()
          const newAttributesMap = new Map<string, AttributeWithScale[]>()
          const newAvailableDefectsMap = new Map<string, string[]>()
          const newCupsPerSampleMap = new Map<string, number>()
          const newClientQualityMap = new Map<string, ClientQuality>()
          const newCommentsMap = new Map<string, string>()
          const newDefectConfigsMap = new Map<string, Map<string, TaintFaultDefect>>()
          const newFlavorDescriptorMap = new Map<string, string>()

          // Process all samples in parallel (no per-sample API calls needed)
          for (const sample of samples) {
            initSampleCuppingConfig(
              sample,
              bulkData.cupping_scores[sample.id] || null,
              newCuppingMap,
              newAttributesMap,
              newAvailableDefectsMap,
              newCupsPerSampleMap,
              newClientQualityMap,
              newDefectConfigsMap,
              newFlavorDescriptorMap
            )

            // Extract cupping comments from bulk assessment data
            const assessment = bulkData.assessments[sample.id]
            if (assessment?.cupping_comments) {
              newCommentsMap.set(sample.id, assessment.cupping_comments)
            }
          }

          // New maps, so the phone view weighs its cards and comments against them afresh
          reconciledLots.current.clear()
          commentsTouched.current.clear()
          setCuppingDataMap(newCuppingMap)
          setAttributesMap(newAttributesMap)
          setAvailableDefectsMap(newAvailableDefectsMap)
          setCupsPerSampleMap(newCupsPerSampleMap)
          setClientQualityMap(newClientQualityMap)
          setCuppingCommentsMap(newCommentsMap)
          setDefectConfigsMap(newDefectConfigsMap)
          setFlavorDescriptorMap(newFlavorDescriptorMap)
        } else {
          setSamples([])
          console.log('No samples assigned:', data.message)
        }
      }
    } catch (error) {
      setLoadFailed(true)
      console.error('Error loading samples:', error)
    } finally {
      setLoading(false)
    }
  }

  // Synchronous — uses quality_spec already on the sample object + pre-fetched cupping score
  const initSampleCuppingConfig = (
    sample: Sample,
    existingScore: { scores: Record<string, any>; defects: any } | null,
    cuppingMap: Map<string, CuppingData>,
    attributesMap: Map<string, AttributeWithScale[]>,
    availableDefectsMap: Map<string, string[]>,
    cupsMap: Map<string, number>,
    clientQualityMap: Map<string, ClientQuality>,
    defectConfigsMap: Map<string, Map<string, TaintFaultDefect>>,
    flavorDescMap?: Map<string, string>
  ) => {
    try {
      const defaultCuppingData: CuppingData = {
        sample_id: sample.id,
        attributes: [],
        defects: []
      }

      const cupsPerSample = sample.quality_spec?.cups_per_sample || 10
      cupsMap.set(sample.id, cupsPerSample)

      // Use quality_spec data already on the sample (from my-samples join)
      if (sample.quality_spec) {
        clientQualityMap.set(sample.id, sample.quality_spec as ClientQuality)

        // Priority: custom_parameters (client-specific) > template.parameters (defaults)
        const customParams = (sample.quality_spec as any)?.custom_parameters
        const templateParams = (sample.quality_spec as any)?.template?.parameters

        // Check cupping attributes (custom first, then template)
        const cuppingAttributes = customParams?.cupping_attributes || templateParams?.cupping_attributes

        if (cuppingAttributes && Array.isArray(cuppingAttributes)) {
          const attributes: AttributeWithScale[] = cuppingAttributes
          attributesMap.set(sample.id, attributes)
          defaultCuppingData.attributes = attributes.map(attr => ({
            attribute: attr.attribute,
            value: null
          }))
        }

        // Check cupping defects (multiple possible locations)
        const cuppingDefects = customParams?.defects ||
                                customParams?.cupping_defects ||
                                customParams?.taint_fault_configuration?.defects ||
                                templateParams?.defects ||
                                templateParams?.cupping_defects ||
                                templateParams?.taint_fault_configuration?.defects

        if (cuppingDefects && Array.isArray(cuppingDefects)) {
          const activeDefects = cuppingDefects
            .filter((d: any) => {
              if (typeof d === 'string') return true
              return d.active !== false
            })
          const defectNames = activeDefects.map((d: any) =>
            typeof d === 'string' ? d : d.name
          )
          availableDefectsMap.set(sample.id, defectNames)

          const configMap = new Map<string, TaintFaultDefect>()
          activeDefects.forEach((d: any) => {
            if (typeof d === 'object' && d.name) {
              configMap.set(d.name, d as TaintFaultDefect)
            }
          })
          defectConfigsMap.set(sample.id, configMap)
        }
      }

      // Apply pre-fetched cupping scores (if any)
      if (existingScore?.scores) {
        const userScore = existingScore
        const scoreKeys = Object.keys(userScore.scores)

        if (defaultCuppingData.attributes.length > 0) {
          defaultCuppingData.attributes = defaultCuppingData.attributes.map(attr => {
            // Try exact match first
            if (userScore.scores[attr.attribute] !== undefined) {
              return { ...attr, value: userScore.scores[attr.attribute] }
            }

            // Try flexible matching (case-insensitive, partial match)
            const attrLower = attr.attribute.toLowerCase()
            const matchingKey = scoreKeys.find(key => {
              const keyLower = key.toLowerCase()
              return attrLower.startsWith(keyLower) || keyLower.startsWith(attrLower) ||
                     attrLower.includes(keyLower) || keyLower.includes(attrLower)
            })

            if (matchingKey) {
              return { ...attr, value: userScore.scores[matchingKey] }
            }

            return { ...attr, value: null }
          })
        }

        // Load flavor descriptor if saved
        if (userScore.scores?.Flavor_descriptor && flavorDescMap) {
          flavorDescMap.set(sample.id, userScore.scores.Flavor_descriptor)
        }

        // Populate defects from saved taints/faults
        if (userScore.defects) {
          defaultCuppingData.defects = parseSavedDefects(userScore.defects)
        }
      }

      // Fallback to Standard template if no cupping attributes were loaded from quality spec
      if (!attributesMap.has(sample.id) || (attributesMap.get(sample.id)?.length ?? 0) === 0) {
        const standardAttrs: AttributeWithScale[] = STANDARD_CUPPING_TEMPLATE.attributes
        attributesMap.set(sample.id, standardAttrs)
        defaultCuppingData.attributes = standardAttrs.map(attr => ({
          attribute: attr.attribute,
          value: null
        }))
      }
      cuppingMap.set(sample.id, defaultCuppingData)
    } catch (error) {
      console.error('Error initializing sample cupping config:', error)
    }
  }


  const updateAttribute = (sampleId: string, attribute: string, value: number | null) => {
    const cuppingData = cuppingDataMap.get(sampleId)
    if (!cuppingData) return

    cuppingData.attributes = cuppingData.attributes.map(attr =>
      attr.attribute === attribute ? { ...attr, value } : attr
    )
    setCuppingDataMap(new Map(cuppingDataMap))
  }

  const incrementScore = (sampleId: string, attribute: string, scale: AttributeScaleType) => {
    const cuppingData = cuppingDataMap.get(sampleId)
    if (!cuppingData) return

    const attr = cuppingData.attributes.find(a => a.attribute === attribute)
    if (!attr) return

    const currentValue = attr.value ?? (scale.type === 'numeric' ? scale.min : 0)
    const increment = scale.type === 'numeric' ? scale.increment : (scale.type === 'boolean' ? (scale.trueValue ?? 10) : 1)
    const maxValue = scale.type === 'numeric' ? scale.max : (scale.type === 'boolean' ? (scale.trueValue ?? 10) : Math.max(...scale.options.map(o => o.value)))
    const newValue = Math.min(currentValue + increment, maxValue)

    updateAttribute(sampleId, attribute, newValue)
  }

  const decrementScore = (sampleId: string, attribute: string, scale: AttributeScaleType) => {
    const cuppingData = cuppingDataMap.get(sampleId)
    if (!cuppingData) return

    const attr = cuppingData.attributes.find(a => a.attribute === attribute)
    if (!attr) return

    const currentValue = attr.value ?? (scale.type === 'numeric' ? scale.min : 0)
    const increment = scale.type === 'numeric' ? scale.increment : (scale.type === 'boolean' ? (scale.trueValue ?? 10) : 1)
    const minValue = scale.type === 'numeric' ? scale.min : (scale.type === 'boolean' ? (scale.falseValue ?? 0) : Math.min(...scale.options.map(o => o.value)))
    const newValue = Math.max(currentValue - increment, minValue)

    updateAttribute(sampleId, attribute, newValue)
  }

  const addDefect = (sampleId: string, defectName: string, cups: number = 1, intensity: number = 1) => {
    const cuppingData = cuppingDataMap.get(sampleId)
    if (!cuppingData) return

    const defectConfig = defectConfigsMap.get(sampleId)?.get(defectName)
    const newDefect: CuppingDefect = {
      id: `${sampleId}-${defectName}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      name: defectName,
      cups_affected: cups,
      intensity: intensity,
      is_taint: classifyDefectAsTaint(defectConfig, intensity)
    }

    cuppingData.defects.push(newDefect)
    setCuppingDataMap(new Map(cuppingDataMap))
  }

  const handleAddDefectClick = (defectName: string) => {
    // Use the defect's configured increment as the initial intensity value
    const sampleId = activeSampleId
    const dConfig = defectConfigsMap.get(sampleId)?.get(defectName)
    const initialIntensity = dConfig?.increment ?? 0.5
    setDefectModalOpen(defectName)
    setModalIntensity(initialIntensity)
    setModalCups(1)
  }

  const handleAddDefectConfirm = (sampleId: string) => {
    if (!defectModalOpen) return

    const defectConfig = defectConfigsMap.get(sampleId)?.get(defectModalOpen)
    const isTaint = classifyDefectAsTaint(defectConfig, modalIntensity)

    // A defect disallowed by the spec does NOT block entry — it means the sample
    // is rejected. Always add the defect, then surface the rejection so the
    // cupper knows why. The out-of-spec defect renders red and feeds the
    // fail/rejected compliance status via validateCuppingDefects.
    const rules = getTaintFaultRules(sampleId)
    const evaluation = evaluateDefectAgainstRules(rules, isTaint)

    // One entry for the defect, carrying the number of cups it affects.
    addDefect(sampleId, defectModalOpen, modalCups, modalIntensity)

    if (evaluation.outOfSpec) {
      const category = isTaint ? 'taint' : 'fault'
      // A type sample is measured, not rejected: the defect is out of range.
      const measuredOnly = samples.find(s => s.id === sampleId)?.sample_type === 'type'
      toast({
        title: measuredOnly ? 'Out of range' : 'Sample Rejected',
        description: measuredOnly
          ? `${defectModalOpen} (${category}) is outside this quality specification (${evaluation.reason}).`
          : `${defectModalOpen} (${category}) is not allowed by this quality specification (${evaluation.reason}). The sample will be marked as rejected.`,
        variant: 'destructive'
      })
    }

    // Reset modal state
    setDefectModalOpen(null)
    setModalIntensity(1)
    setModalCups(1)
  }

  const updateDefect = (sampleId: string, defectId: string, updates: Partial<CuppingDefect>) => {
    const cuppingData = cuppingDataMap.get(sampleId)
    if (!cuppingData) return

    cuppingData.defects = cuppingData.defects.map(d => {
      if (d.id === defectId) {
        const updatedDefect = { ...d, ...updates, saved: undefined }
        // Re-classify when intensity changes, using the per-defect spec.
        // Defects with taint_range=null are always faults regardless of intensity.
        if (updates.intensity !== undefined) {
          const defectConfig = defectConfigsMap.get(sampleId)?.get(d.name)
          updatedDefect.is_taint = classifyDefectAsTaint(defectConfig, updates.intensity)
        }
        return updatedDefect
      }
      return d
    })
    setCuppingDataMap(new Map(cuppingDataMap))
  }

  const removeDefect = (sampleId: string, defectId: string) => {
    const cuppingData = cuppingDataMap.get(sampleId)
    if (!cuppingData) return

    cuppingData.defects = cuppingData.defects.filter(d => d.id !== defectId)
    setCuppingDataMap(new Map(cuppingDataMap))
  }

  // The server has this cupper's row for the lot: the phone view saves it from the first change
  const markServerRow = (id: string) => setSamples(prev => withServerRow(prev, id))

  const handleSaveCurrent = async () => {
    if (!activeSampleId) return

    try {
      setSaving(true)
      const cuppingData = cuppingDataMap.get(activeSampleId)

      if (!cuppingData) {
        console.error('[SAVE ERROR] No cupping data found for active sample')
        toast({
          title: 'Error',
          description: 'No cupping data to save',
          variant: 'destructive'
        })
        return
      }

      // Call the API to save cupping scores
      const flavorDesc = flavorDescriptorMap.get(activeSampleId)
      const sensoryPayload = sensoryCard.payloadFor(activeSampleId)
      const response = await fetch(`/api/samples/${activeSampleId}/cupping-score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildScoreBody({
          attributes: cuppingData.attributes,
          flavorDescriptor: flavorDesc,
          defects: computerDefectBuckets(cuppingData.defects),
          comments: cuppingCommentsMap.get(activeSampleId) ?? null,
          sensory: sensoryPayload ?? undefined,
        }))
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save cupping score')
      }
      markServerRow(activeSampleId)
      if (userProfile) removeLocalCard(userProfile.id, activeSampleId) // the saved card supersedes the phone's

      toast({
        title: 'Success',
        description: 'Cupping data saved successfully!',
      })
    } catch (error: any) {
      console.error('Error saving cupping data:', error)
      toast({
        title: 'Error',
        description: error.message || 'An unexpected error occurred. Please try again.',
        variant: 'destructive'
      })
    } finally {
      setSaving(false)
    }
  }

  const handleOpenValidationModal = () => {
    if (!activeSampleId) return
    setValidationSampleId(activeSampleId)
    setValidationModalOpen(true)
  }

  const handleGenerateCertificate = async () => {
    if (!activeSampleId) {
      toast({
        title: 'Error',
        description: 'No sample selected',
        variant: 'destructive'
      })
      return
    }

    try {
      setGeneratingCertificate(true)

      // First, ensure the certificate record exists (POST creates it if needed)
      const createResponse = await fetch(`/api/samples/${activeSampleId}/certificate`, {
        method: 'POST',
      })

      if (!createResponse.ok) {
        const errorData = await createResponse.json()
        throw new Error(errorData.details || errorData.error || 'Failed to create certificate')
      }

      // The certificate record is all we create here. The PDF is rendered on
      // demand from /certificates, so there is nothing to download at this
      // point - no save dialog is prompted.
      toast({
        title: 'Certificate created',
        description: 'The certificate is saved and available under Certificates.',
      })
    } catch (error: any) {
      console.error('Error generating certificate:', error)
      toast({
        title: 'Error',
        description: error.message || 'Failed to generate certificate',
        variant: 'destructive'
      })
    } finally {
      setGeneratingCertificate(false)
    }
  }

  const handleFinalizeScores = async (
    result: { decision: 'approved' | 'rejected' | 'pending' },
  ) => {
    const validatedId = activeSampleId

    // Reveal the certificate button only for a lot that HAS a certificate.
    // 'pending' means the cupping is recorded and the grading is missing:
    // Generate Certificate on such a lot is exactly how SAK-011933/26 went out
    // ungraded (2026-10-05). loadSamples reseeds the set from the certificates
    // that exist whenever the page is opened again.
    if (validatedId && result.decision !== 'pending') {
      setFinalizedSamples(prev => new Set([...prev, validatedId]))
    }

    // Drop the lot out of the queue NOW, whatever the outcome: its cupping is
    // done. 'pending' (grading missing) leaves it at workflow_stage 'review',
    // 'approved'/'rejected' at 'certified'/'rejected'; the queue query
    // excludes all three —
    // but this page has no realtime subscription and never refetched after
    // finalize, so a validated lot used to sit in the tab strip (and stay the
    // active tab) until someone reloaded by hand. The point of the queue is
    // that what is on it still needs your action: leave to cup something else,
    // come back, and only the outstanding lots are there.
    //
    // Removed from local state rather than refetched, deliberately: the server
    // has already told us the outcome, and a refetch would re-seed every OTHER
    // tab's cupping grid from the last saved row — silently discarding scores
    // the cupper had typed there but not yet saved.
    if (validatedId) {
      // Computed from the CURRENT render's `samples`, not inside a setState
      // updater — an updater must be pure, and calling setActiveSampleId from
      // inside one fires twice under StrictMode.
      const remaining = samples.filter(s => s.id !== validatedId)
      const wasAt = samples.findIndex(s => s.id === validatedId)
      // No "keep the last one" guard: validating the ONLY lot on the queue has
      // to empty it, or the toast says the lot has left while it is still the
      // active tab. The page has its own empty state for exactly this.
      setSamples(remaining)
      if (activeSampleId === validatedId) {
        // Land on whatever slid into the vacated slot, else the last lot, else
        // nothing at all.
        setActiveSampleId((remaining[wasAt] ?? remaining[remaining.length - 1])?.id ?? '')
      }
    }

    // The validation modal already told the user what a 'pending' finalize
    // means (cupping recorded, grading missing).
    if (result.decision === 'pending') return

    toast({
      title: result.decision === 'approved' ? 'Sample approved' : 'Sample rejected',
      description: 'The certificate is under Certificates. The lot has left the cupping queue.',
      variant: result.decision === 'approved' ? 'default' : 'destructive',
    })
  }

  const handleEditCupperScore = (cupperId: string) => {
    // TODO: Implement logic to allow editing a specific cupper's scores
    toast({
      title: 'Edit Cupper Score',
      description: `Opening score editor for cupper: ${cupperId}`,
    })
  }

  const handleScanCards = async (files: FileList) => {
    if (!files || files.length === 0) return

    setIsProcessingOCR(true)
    setProcessingProgress({ current: 0, total: files.length })

    const extractedData: any[] = []
    const errors: string[] = []

    try {
      // Process each file
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        setProcessingProgress({ current: i + 1, total: files.length })

        let storagePath: string | null = null

        try {
          // Upload image to Supabase Storage for URL-based OCR processing
          // This bypasses Vercel's 4.5MB body limit and allows full resolution images
          const fileExt = file.name.split('.').pop() || 'jpg'
          storagePath = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`

          console.log(`Uploading image to storage: ${storagePath} (${(file.size / 1024 / 1024).toFixed(2)}MB)`)

          const { error: uploadError } = await supabase.storage
            .from('ocr-temp')
            .upload(storagePath, file, {
              cacheControl: '300', // 5 minute cache
              upsert: false,
            })

          if (uploadError) {
            throw new Error(`Failed to upload image: ${uploadError.message}`)
          }

          // Get a short-lived signed URL (bucket is private; 10 min covers upload + OCR)
          const { data: urlData, error: signErr } = await supabase.storage
            .from('ocr-temp')
            .createSignedUrl(storagePath, 600)

          if (signErr || !urlData?.signedUrl) {
            supabase.storage.from('ocr-temp').remove([storagePath]).catch(console.error)
            errors.push(`${file.name}: Failed to sign image URL: ${signErr?.message || 'unknown error'}`)
            continue
          }

          const imageUrl = urlData.signedUrl
          console.log(`Image uploaded, calling OCR API with signed URL`)

          // Call OCR API with image URL (JSON body instead of FormData)
          const response = await fetch('/api/cupping/ocr/process-card', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              image_url: imageUrl,
              storage_path: storagePath,
            }),
          })

          const result = await response.json()

          // Clean up temp image after processing
          if (storagePath) {
            supabase.storage.from('ocr-temp').remove([storagePath]).catch(console.error)
          }

          if (!response.ok) {
            errors.push(`${file.name}: ${result.error || 'Failed to process'}`)
            continue
          }

          // Store extracted data with image preview
          const imagePreview = URL.createObjectURL(file)
          extractedData.push({
            ...result,
            imagePreview,
            fileName: file.name,
          })

        } catch (error: any) {
          console.error(`Error processing ${file.name}:`, error)
          errors.push(`${file.name}: ${error.message || 'Processing failed'}`)
          // Clean up temp image on error
          if (storagePath) {
            supabase.storage.from('ocr-temp').remove([storagePath]).catch(console.error)
          }
        }
      }

      // Close scan dialog
      setScanDialogOpen(false)
      setIsProcessingOCR(false)
      setProcessingProgress({ current: 0, total: 0 })

      // Show results
      if (extractedData.length > 0) {
        setExtractedCards(extractedData)
        setOcrValidationOpen(true)

        if (errors.length > 0) {
          toast({
            title: 'Partial Success',
            description: `Processed ${extractedData.length} of ${files.length} cards. ${errors.length} failed.`,
            variant: 'destructive',
          })
        } else {
          toast({
            title: 'Cards Scanned',
            description: `Successfully processed ${extractedData.length} card${extractedData.length > 1 ? 's' : ''}`,
          })
        }
      } else {
        toast({
          title: 'Scan Failed',
          description: errors.length > 0 ? errors[0] : 'No cards could be processed',
          variant: 'destructive',
        })
      }

    } catch (error: any) {
      console.error('Error during OCR processing:', error)
      toast({
        title: 'Error',
        description: error.message || 'Failed to process cupping cards',
        variant: 'destructive',
      })
      setScanDialogOpen(false)
      setIsProcessingOCR(false)
      setProcessingProgress({ current: 0, total: 0 })
    }
  }

  const handleOCRSubmit = async (validatedData: any[]) => {
    try {
      const response = await fetch('/api/cupping/scores/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scores: validatedData }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Failed to submit scores')
      }

      toast({
        title: 'Success',
        description: result.message || 'Cupping scores submitted successfully',
      })

      // Close validation dialog
      setOcrValidationOpen(false)
      setExtractedCards([])

      // Reload samples to reflect any changes
      loadSamples()

    } catch (error: any) {
      console.error('Error submitting OCR scores:', error)
      toast({
        title: 'Submission Failed',
        description: error.message || 'Failed to submit cupping scores',
        variant: 'destructive',
      })
    }
  }

  if (loading) {
    return (
      <MainLayout>
        <div className="flex items-center justify-center h-full">
          <div className="text-muted-foreground">Loading samples...</div>
        </div>
      </MainLayout>
    )
  }

  if (view.phone) {
    return (
      <MainLayout>
        <LabPhoneView
          specialtySessionId={specialtySessionId}
          store={buildLabCardStore({
            cupperId: userProfile?.id ?? '',
            samples,
            activeId: activeSampleId,
            setActiveId: setActiveSampleId,
            emptyText: {
              title: 'No samples assigned to you',
              body: `You don't have any samples assigned for cupping. ${
                userProfile?.is_cupper || userProfile?.is_q_grader
                  ? 'Samples must be assigned to you through a cupping session.'
                  : 'You need to be designated as a cupper to see cupping samples.'
              }`,
            },
            cuppingDataMap,
            setCuppingDataMap,
            attributesMap,
            availableDefectsMap,
            defectConfigsMap,
            cupsPerSampleMap,
            clientQualityMap,
            flavorDescriptorMap,
            setFlavorDescriptorMap,
            cuppingCommentsMap,
            setCuppingCommentsMap,
            sensory: sensoryCard,
            status: id => getCuppingComplianceStatus(id).status,
            markServerRow,
            reconciledLots: reconciledLots.current,
            commentsTouched: commentsTouched.current,
          })}
          onFullPage={() => view.setFullPage(true)}
        />
      </MainLayout>
    )
  }

  if (samples.length === 0) {
    return (
      <MainLayout>
        <div className="flex items-center justify-center h-full">
          <div className="text-center space-y-4">
            <Coffee className="h-16 w-16 mx-auto text-muted-foreground" />
            <h2 className="text-xl font-semibold">No samples assigned to you</h2>
            <p className="text-muted-foreground max-w-md">
              You don&apos;t have any samples assigned for cupping.
              {userProfile?.is_cupper || userProfile?.is_q_grader ? (
                <> Samples must be assigned to you through a cupping session.</>
              ) : (
                <> You need to be designated as a cupper to see cupping samples.</>
              )}
            </p>
            {assignmentStats && (
              <p className="text-xs text-muted-foreground">
                Assigned: {assignmentStats.total_assigned} | Scored: {assignmentStats.scored}
              </p>
            )}
            <Button onClick={() => router.push('/samples')}>
              Back to Samples
            </Button>
          </div>
        </div>
      </MainLayout>
    )
  }

  const activeSample = samples.find(s => s.id === activeSampleId)
  const activeCuppingData = cuppingDataMap.get(activeSampleId)
  const activeAttributes = attributesMap.get(activeSampleId) || []
  const activeAvailableDefects = availableDefectsMap.get(activeSampleId) || []
  const activeCups = cupsPerSampleMap.get(activeSampleId) || 10

  return (
    <MainLayout>
      <div className="h-full bg-background">
        {/* Top-level Navigation: Cupping vs Reports with Action Buttons */}
        <Tabs value={activeView} onValueChange={(v) => setActiveView(v as 'cupping' | 'reports')} className="w-full h-full flex flex-col">
          <div className="border-b bg-card">
            <TabsList className="h-12 bg-transparent border-b-0 rounded-none w-full justify-between">
              <div className="flex">
                <TabsTrigger value="cupping" className="gap-2">
                  <Coffee className="h-4 w-4" />
                  Cupping Table
                </TabsTrigger>
                <TabsTrigger value="reports" className="gap-2">
                  <BarChart3 className="h-4 w-4" />
                  Reports
                </TabsTrigger>
              </div>
              <div className="flex gap-2 mr-2">
                {view.fullPage && !view.wide && (
                  <Button variant="outline" size="sm" onClick={() => view.setFullPage(false)}>
                    <Smartphone className="h-4 w-4 mr-2" />
                    Phone view
                  </Button>
                )}
                <Button
                  onClick={() => setScanDialogOpen(true)}
                  variant="default"
                  size="sm"
                >
                  <Camera className="h-4 w-4 mr-2" />
                  Scan Cards
                </Button>
                <Button
                  onClick={handleOpenValidationModal}
                  variant="outline"
                  size="sm"
                >
                  <Eye className="h-4 w-4 mr-2" />
                  Validate & Review
                </Button>
                {finalizedSamples.has(activeSampleId) && (
                  <Button
                    onClick={handleGenerateCertificate}
                    disabled={generatingCertificate}
                    variant="outline"
                    size="sm"
                  >
                    <FileDown className="h-4 w-4 mr-2" />
                    {generatingCertificate ? 'Generating...' : 'Generate Certificate'}
                  </Button>
                )}
                <Button
                  onClick={() => setEditCertificateOpen(true)}
                  disabled={!activeSampleId}
                  variant="outline"
                  size="sm"
                >
                  <Pencil className="h-4 w-4 mr-2" />
                  Edit
                </Button>
              </div>
            </TabsList>
          </div>

          {/* Slide-up score sheet: one attribute at a time, with arrows to the next */}
          <ScoreSheet
            items={activeAttributes.map(({ attribute, scale, validation_rule }) => ({
              key: attribute,
              label: attribute,
              hint: specHint(validation_rule),
              scale,
              value: activeCuppingData?.attributes.find(a => a.attribute === attribute)?.value ?? null,
            }))}
            index={activeView === 'cupping' ? sheetIndex : null}
            onIndexChange={setSheetIndex}
            onChange={(attribute, v) => {
              setRawInputMap(prev => { const m = new Map(prev); m.delete(`${activeSampleId}:${attribute}`); return m })
              updateAttribute(activeSampleId, attribute, v)
            }}
            format={(n) => String(n)}
            text={{ done: 'Done', previous: 'Previous attribute', next: 'Next attribute', yes: 'Yes', no: 'No', notScored: 'Not scored' }}
            accentClassName="bg-primary text-primary-foreground"
          />

          {/* Cupping Tab Content */}
          <TabsContent value="cupping" className="m-0 flex-1">
            {/* Sample Tabs */}
            <Tabs value={activeSampleId} onValueChange={setActiveSampleId} className="w-full h-full flex flex-col">
          <SampleTabsNavigation
            samples={cuppingSampleTabItems}
            activeSampleId={activeSampleId}
            onSampleChange={setActiveSampleId}
          />

          {samples.map(sample => {
            const cuppingData = cuppingDataMap.get(sample.id)
            const attributes = attributesMap.get(sample.id) || []
            const availableDefects = availableDefectsMap.get(sample.id) || []
            const cups = cupsPerSampleMap.get(sample.id) || 10
            const clientQuality = clientQualityMap.get(sample.id)

            return (
              <TabsContent key={sample.id} value={sample.id} className="m-0">
                {/* Sample Info Bar with Visibility Toggles */}
                <div className="border-b bg-card/50 px-6 py-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-6 text-sm">
                      {/* Quality */}
                      {visibility.showQuality && (sample.quality_spec?.template || clientQuality) && (
                        <div className="flex items-center gap-1">
                          <span className="text-xs uppercase text-muted-foreground/70">Quality:</span>
                          <span>{clientQuality?.custom_name || sample.quality_spec?.template?.name_en}</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-5 w-5 p-0"
                            onClick={() => toggleVisibility('showQuality')}
                          >
                            <EyeOff className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                      {!visibility.showQuality && (sample.quality_spec?.template || clientQuality) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6"
                          onClick={() => toggleVisibility('showQuality')}
                        >
                          <Eye className="h-3 w-3 mr-1" /> Quality
                        </Button>
                      )}

                      {/* Client (QC Client) */}
                      {visibility.showBuyer && sample.client && (
                        <div className="flex items-center gap-1">
                          <span className="text-xs uppercase text-muted-foreground/70">Client:</span>
                          <span>{sample.client.company}</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-5 w-5 p-0"
                            onClick={() => toggleVisibility('showBuyer')}
                          >
                            <EyeOff className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                      {!visibility.showBuyer && sample.client && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6"
                          onClick={() => toggleVisibility('showBuyer')}
                        >
                          <Eye className="h-3 w-3 mr-1" /> Client
                        </Button>
                      )}

                      {/* Supplier */}
                      {visibility.showSupplier && sample.supplier && (
                        <div className="flex items-center gap-1">
                          <span className="text-xs uppercase text-muted-foreground/70">Supplier:</span>
                          <span>{sample.supplier.company}</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-5 w-5 p-0"
                            onClick={() => toggleVisibility('showSupplier')}
                          >
                            <EyeOff className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                      {!visibility.showSupplier && sample.supplier && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6"
                          onClick={() => toggleVisibility('showSupplier')}
                        >
                          <Eye className="h-3 w-3 mr-1" /> Supplier
                        </Button>
                      )}

                      {/* Exporter */}
                      {visibility.showExporter && sample.exporter_legacy && (
                        <div className="flex items-center gap-1">
                          <span className="text-xs uppercase text-muted-foreground/70">Exporter:</span>
                          <span>{sample.exporter_legacy}</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-5 w-5 p-0"
                            onClick={() => toggleVisibility('showExporter')}
                          >
                            <EyeOff className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                      {!visibility.showExporter && sample.exporter_legacy && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6"
                          onClick={() => toggleVisibility('showExporter')}
                        >
                          <Eye className="h-3 w-3 mr-1" /> Exporter
                        </Button>
                      )}

                      {/* Cups per sample badge */}
                      <Badge variant="secondary" className="text-xs">
                        {cups} cups
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        onClick={handleSaveCurrent}
                        disabled={saving}
                      >
                        <Save className="h-5 w-5" />
                        {saving ? 'Saving...' : 'Save'}
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Cupping Content */}
                <div className="p-6">
                  {attributes.length === 0 ? (
                    <Card>
                      <CardContent className="py-12 text-center">
                        <Coffee className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
                        <h3 className="text-lg font-semibold mb-2">No cupping template configured</h3>
                        <p className="text-muted-foreground">
                          This sample&apos;s quality specification does not have cupping attributes configured.
                        </p>
                      </CardContent>
                    </Card>
                  ) : (
                    <div className="space-y-4">
                      {/* Attributes Section - Table Layout with separate Radar Chart */}
                      <div className="flex gap-6 items-start">
                        {/* Attributes Table */}
                        <table className="border-collapse">
                          <tbody>
                            {attributes.map(({ attribute, scale, validation_rule }, attrIndex) => {
                              const attrScore = cuppingData?.attributes.find(a => a.attribute === attribute)
                              const value = attrScore?.value ?? null

                              const hasValue = value !== null
                              const isWithinSpec = hasValue && validation_rule
                                ? validateScoreAgainstRule(value, validation_rule).valid
                                : true

                              const validationDisplay = validation_rule
                                ? validation_rule.type === 'minimum'
                                  ? `≥${validation_rule.min_value}`
                                  : `${validation_rule.min_value}-${validation_rule.max_value}`
                                : null

                              const isFlavorAttr = isFlavorAttribute(attribute)
                              const increment = scoreStep(scale) ?? 1

                              const roundToIncrement = (v: number, inc: number): number => {
                                return Math.round(v / inc) * inc
                              }

                              if (scale.type === 'numeric') {
                                return (
                                  <tr key={attribute} className="h-10">
                                    <td className="pr-4 py-1">
                                      <button
                                        type="button"
                                        onClick={() => setSheetIndex(attrIndex)}
                                        title="Score in the panel"
                                        className={`text-sm font-medium whitespace-nowrap underline decoration-dotted decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground ${hasValue && !isWithinSpec ? 'text-destructive' : ''}`}
                                      >
                                        {attribute}
                                      </button>
                                      {validationDisplay && (
                                        <span className="text-[10px] text-muted-foreground ml-1.5">
                                          {validationDisplay}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-1">
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={rawInputMap.get(`${sample.id}:${attribute}`) ?? (hasValue ? String(value) : '')}
                                          onFocus={(e) => e.target.select()}
                                          onChange={(e) => {
                                            const inputVal = e.target.value
                                            const key = `${sample.id}:${attribute}`
                                            if (inputVal === '') {
                                              setRawInputMap(prev => { const m = new Map(prev); m.delete(key); return m })
                                              updateAttribute(sample.id, attribute, null)
                                              return
                                            }
                                            // Comma or dot: a Brazilian or European phone keypad only offers a comma
                                            if (DECIMAL_TYPING.test(inputVal)) {
                                              // Store raw text so "4." displays correctly while typing
                                              setRawInputMap(prev => new Map(prev).set(key, inputVal))
                                              const v = parseDecimal(inputVal)
                                              if (!isNaN(v) && v >= 0 && v <= scale.max) {
                                                updateAttribute(sample.id, attribute, v)
                                              }
                                            }
                                          }}
                                          onBlur={() => {
                                            const key = `${sample.id}:${attribute}`
                                            const raw = rawInputMap.get(key) ?? (hasValue ? String(value) : '')
                                            // Clear raw input tracking
                                            setRawInputMap(prev => { const m = new Map(prev); m.delete(key); return m })
                                            if (raw === '' || raw === '.' || raw === ',') {
                                              updateAttribute(sample.id, attribute, null)
                                              return
                                            }
                                            const v = parseDecimal(raw)
                                            if (isNaN(v)) {
                                              updateAttribute(sample.id, attribute, null)
                                              return
                                            }
                                            const clamped = Math.min(Math.max(v, scale.min), scale.max)
                                            const rounded = roundToIncrement(clamped, increment)
                                            const final = Math.min(Math.max(rounded, scale.min), scale.max)
                                            const clean = Math.round(final * 10000) / 10000
                                            updateAttribute(sample.id, attribute, clean)
                                          }}
                                          className="w-[64px] px-2 py-1 text-center border rounded text-sm font-semibold"
                                        />
                                        {isFlavorAttr && (
                                          <Select
                                            value={flavorDescriptorMap.get(sample.id) || ''}
                                            onValueChange={(val) => {
                                              const newMap = new Map(flavorDescriptorMap)
                                              newMap.set(sample.id, val)
                                              setFlavorDescriptorMap(newMap)
                                            }}
                                          >
                                            <SelectTrigger className="w-[110px] h-8 text-xs">
                                              <SelectValue placeholder="Descriptor..." />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {FLAVOR_DESCRIPTORS.map(desc => (
                                                <SelectItem key={desc} value={desc}>{desc}</SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                )
                              }

                              if (scale.type === 'wording' && scale.options) {
                                const sortedOptions = [...scale.options].sort((a, b) => a.display_order - b.display_order)
                                const selectedOption = sortedOptions.find(o => o.value === value)
                                const minVal = Math.min(...sortedOptions.map(o => o.value))
                                const maxVal = Math.max(...sortedOptions.map(o => o.value))

                                return (
                                  <tr key={attribute} className="h-10">
                                    <td className="pr-4 py-1">
                                      <button
                                        type="button"
                                        onClick={() => setSheetIndex(attrIndex)}
                                        title="Score in the panel"
                                        className={`text-sm font-medium whitespace-nowrap underline decoration-dotted decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground ${hasValue && !isWithinSpec ? 'text-destructive' : ''}`}
                                      >
                                        {attribute}
                                      </button>
                                      {validationDisplay && (
                                        <span className="text-[10px] text-muted-foreground ml-1.5">
                                          {validationDisplay}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-1">
                                      <div className="flex items-center gap-2">
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={rawInputMap.get(`${sample.id}:${attribute}`) ?? (hasValue ? String(value) : '')}
                                          onFocus={(e) => e.target.select()}
                                          onChange={(e) => {
                                            const inputVal = e.target.value
                                            const key = `${sample.id}:${attribute}`
                                            if (inputVal === '') {
                                              setRawInputMap(prev => { const m = new Map(prev); m.delete(key); return m })
                                              updateAttribute(sample.id, attribute, null)
                                              return
                                            }
                                            if (DECIMAL_TYPING.test(inputVal)) {
                                              setRawInputMap(prev => new Map(prev).set(key, inputVal))
                                              const v = parseDecimal(inputVal)
                                              if (!isNaN(v) && v >= minVal && v <= maxVal) {
                                                updateAttribute(sample.id, attribute, v)
                                              }
                                            }
                                          }}
                                          onBlur={() => {
                                            const key = `${sample.id}:${attribute}`
                                            const raw = rawInputMap.get(key) ?? (hasValue ? String(value) : '')
                                            setRawInputMap(prev => { const m = new Map(prev); m.delete(key); return m })
                                            if (raw === '') {
                                              updateAttribute(sample.id, attribute, null)
                                              return
                                            }
                                            const v = parseDecimal(raw)
                                            if (isNaN(v)) {
                                              updateAttribute(sample.id, attribute, null)
                                            } else {
                                              // A word's own value, or a quarter point between the words
                                              const clamped = Math.min(Math.max(v, minVal), maxVal)
                                              const onWord = sortedOptions.some(o => Math.abs(o.value - clamped) < 1e-9)
                                              updateAttribute(sample.id, attribute, onWord ? clamped : roundToIncrement(clamped, increment))
                                            }
                                          }}
                                          className="w-[48px] px-1 py-1 text-center border rounded text-sm font-semibold"
                                        />
                                        <Select
                                          value={selectedOption?.label || ''}
                                          onValueChange={(label) => {
                                            const option = scale.options.find(o => o.label === label)
                                            if (option) {
                                              updateAttribute(sample.id, attribute, option.value)
                                            }
                                          }}
                                        >
                                          <SelectTrigger className="w-[110px] h-8 text-xs">
                                            <SelectValue placeholder="Select..." />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {sortedOptions.map((option) => (
                                              <SelectItem key={option.label} value={option.label}>
                                                {option.label} ({option.value})
                                              </SelectItem>
                                          ))}
                                          </SelectContent>
                                        </Select>
                                        {isFlavorAttr && (
                                          <Select
                                            value={flavorDescriptorMap.get(sample.id) || ''}
                                            onValueChange={(val) => {
                                              const newMap = new Map(flavorDescriptorMap)
                                              newMap.set(sample.id, val)
                                              setFlavorDescriptorMap(newMap)
                                            }}
                                          >
                                            <SelectTrigger className="w-[110px] h-8 text-xs">
                                              <SelectValue placeholder="Descriptor..." />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {FLAVOR_DESCRIPTORS.map(desc => (
                                                <SelectItem key={desc} value={desc}>{desc}</SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                )
                              }

                              if (scale.type === 'boolean') {
                                const trueValue = scale.trueValue ?? 10
                                const falseValue = scale.falseValue ?? 0
                                const isChecked = value === trueValue
                                const trueLabel = scale.trueLabel ?? 'Yes'
                                const falseLabel = scale.falseLabel ?? 'No'

                                return (
                                  <tr key={attribute} className="h-10">
                                    <td className="pr-4 py-1">
                                      <button
                                        type="button"
                                        onClick={() => setSheetIndex(attrIndex)}
                                        title="Score in the panel"
                                        className={`text-sm font-medium underline decoration-dotted decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground ${hasValue && !isWithinSpec ? 'text-destructive' : ''}`}
                                      >
                                        {attribute}
                                      </button>
                                    </td>
                                    <td className="py-1">
                                      <div className="flex items-center gap-2">
                                        <Checkbox
                                          id={`${sample.id}-${attribute}`}
                                          checked={isChecked}
                                          onCheckedChange={(checked) => {
                                            updateAttribute(sample.id, attribute, checked ? trueValue : falseValue)
                                          }}
                                          className="h-5 w-5"
                                        />
                                        <span className={`text-xs ${isChecked ? 'text-green-600' : 'text-muted-foreground'}`}>
                                          {isChecked ? trueLabel : falseLabel}
                                        </span>
                                      </div>
                                    </td>
                                  </tr>
                                )
                              }

                              return null
                            })}
                          </tbody>
                        </table>

                        <AttributeSpiderChart cuppingData={cuppingData} attributes={attributes} theme={theme} />
                      </div>

                      <CuppingDefectsPanel
                        sampleId={sample.id}
                        cups={cups}
                        availableDefects={availableDefects}
                        cuppingData={cuppingData}
                        defectModalOpen={defectModalOpen}
                        setDefectModalOpen={setDefectModalOpen}
                        modalIntensity={modalIntensity}
                        setModalIntensity={setModalIntensity}
                        modalCups={modalCups}
                        setModalCups={setModalCups}
                        defectConfigsMap={defectConfigsMap}
                        classifyDefectAsTaint={classifyDefectAsTaint}
                        isDefectOutOfSpec={isDefectOutOfSpec}
                        validateCuppingDefects={validateCuppingDefects}
                        handleAddDefectClick={handleAddDefectClick}
                        handleAddDefectConfirm={handleAddDefectConfirm}
                        removeDefect={removeDefect}
                      />
                    </div>
                  )}

                  {sensoryCard.configMap[sample.id] && (
                    <SensoryCardRow
                      config={sensoryCard.configMap[sample.id]}
                      value={sensoryCard.valueMap[sample.id] ?? null}
                      onChange={(v) => sensoryCard.setValue(sample.id, v)}
                    />
                  )}

                  {/* Cupping Comments */}
                  <div className="mt-3">
                    <Label className="text-xs font-medium mb-1 block">Comments</Label>
                    <Textarea
                      placeholder="Cupping notes for this sample..."
                      value={cuppingCommentsMap.get(sample.id) || ''}
                      onChange={(e) => {
                        const newMap = new Map(cuppingCommentsMap)
                        newMap.set(sample.id, e.target.value)
                        setCuppingCommentsMap(newMap)
                      }}
                      className="text-xs min-h-[60px] resize-none"
                    />
                  </div>
                </div>
              </TabsContent>
            )
          })}
            </Tabs>
          </TabsContent>

          {/* Reports Tab Content */}
          <TabsContent value="reports" className="m-0 flex-1 overflow-auto">
            <CuppingReports />
          </TabsContent>
        </Tabs>
      </div>

      {/* Validation Modal */}
      <CuppingValidationModal
        open={validationModalOpen}
        onOpenChange={setValidationModalOpen}
        sampleId={validationSampleId}
        sampleReference={activeSample ? sampleShortName(activeSample) ?? undefined : undefined}
        onFinalize={handleFinalizeScores}
        onEditScore={handleEditCupperScore}
      />

      {/* Scan Cards Dialog */}
      <Dialog open={scanDialogOpen} onOpenChange={(open) => {
        if (!isProcessingOCR) {
          setScanDialogOpen(open)
        }
      }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Scan Cupping Cards</DialogTitle>
            <DialogDescription>
              Upload images of completed cupping cards to extract scores automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {isProcessingOCR ? (
              // Processing state
              <div className="space-y-4 py-8">
                <div className="flex flex-col items-center gap-4">
                  <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
                  <div className="text-center space-y-1">
                    <p className="text-sm font-medium">Processing Cards...</p>
                    <p className="text-xs text-muted-foreground">
                      {processingProgress.current} of {processingProgress.total} cards
                    </p>
                  </div>
                  <div className="w-full bg-muted rounded-full h-2">
                    <div
                      className="bg-primary h-2 rounded-full transition-all duration-300"
                      style={{ width: `${(processingProgress.current / processingProgress.total) * 100}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              // Upload state
              <div className="space-y-3">
                {/* File Upload Input */}
                <div className="flex flex-col items-center gap-4 p-6 border-2 border-dashed border-border rounded-lg hover:border-primary/50 transition-colors">
                  <Camera className="h-12 w-12 text-muted-foreground" />
                  <div className="text-center space-y-1">
                    <p className="text-sm font-medium">Upload Card Images</p>
                    <p className="text-xs text-muted-foreground">
                      Select multiple images or take photos with your camera
                    </p>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    onChange={(e) => {
                      const files = e.target.files
                      if (files && files.length > 0) {
                        handleScanCards(files)
                      }
                    }}
                    className="w-full text-sm file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-primary file:text-primary-foreground hover:file:bg-primary/90 cursor-pointer"
                  />
                </div>

                <div className="text-xs text-muted-foreground text-center space-y-1">
                  <p>• Ensure good lighting and clear focus</p>
                  <p>• Cards should be flat and fully visible</p>
                  <p>• QR code must be readable</p>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* OCR Validation Dialog */}
      <OCRValidationDialog
        open={ocrValidationOpen}
        onOpenChange={setOcrValidationOpen}
        extractedCards={extractedCards}
        onSubmit={handleOCRSubmit}
      />

      {/* Certificate Edit Dialog */}
      <CertificateEditDialog
        open={editCertificateOpen}
        onOpenChange={setEditCertificateOpen}
        sampleId={activeSampleId}
        onSaved={() => {
          toast({
            title: 'Certificate Updated',
            description: 'Certificate data has been updated. Regenerate the certificate to see changes.'
          })
        }}
      />

      {/* Auto-open scan dialog from URL parameter */}
      <Suspense fallback={null}>
        <ScanDialogTrigger onTrigger={() => setScanDialogOpen(true)} loading={loading} />
      </Suspense>
    </MainLayout>
  )
}

// ErrorBoundary to prevent white-screen crashes (e.g. null score fields)
interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
  errorInfo: ErrorInfo | null
}

class CuppingErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: null, errorInfo: null }
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Cupping page error:', error, errorInfo)
    this.setState({ errorInfo })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="bg-background border rounded-lg shadow-lg p-6 max-w-lg w-full mx-4 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-destructive">Something went wrong</h2>
              <p className="text-sm text-muted-foreground">
                {this.state.error?.message || 'An unexpected error occurred on the cupping page.'}
              </p>
            </div>
            {this.state.errorInfo?.componentStack && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer select-none">Component stack</summary>
                <pre className="mt-2 whitespace-pre-wrap break-all bg-muted rounded p-2 max-h-40 overflow-y-auto">
                  {this.state.errorInfo.componentStack}
                </pre>
              </details>
            )}
            <button
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              onClick={() => window.location.reload()}
            >
              Reload page
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// Export with Suspense boundary for Next.js 15+
export default function CuppingPage() {
  return (
    <CuppingErrorBoundary>
      <Suspense fallback={<div>Loading...</div>}>
        <CuppingPageContent />
      </Suspense>
    </CuppingErrorBoundary>
  )
}
