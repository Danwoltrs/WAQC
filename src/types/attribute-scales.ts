/**
 * Flexible Attribute Scale System
 * Supports both numeric and wording-based scales for cupping attributes
 */

// ========================================
// SCALE TYPES
// ========================================

/**
 * Numeric scale configuration
 * Simple min-max range with increment steps
 */
export interface NumericScale {
  type: 'numeric'
  min: number
  max: number
  increment: number // Step size (e.g., 0.25, 0.5, 1.0)
  /** Score in this step only, not in quarter points (a scale set for a whole calibration session). */
  exact?: boolean
}

/**
 * Wording scale option
 * Text label with assigned numeric value
 */
export interface WordingScaleOption {
  label: string // Human-readable label (e.g., "Outstanding", "Good", "Poor")
  value: number // Numeric value for validation (e.g., 10, 7, 3)
  display_order: number // Order in which to display (0-indexed)
}

/**
 * Wording scale configuration
 * Custom text-based scale with assigned numeric values
 */
export interface WordingScale {
  type: 'wording'
  options: WordingScaleOption[]
  /** Score the words only, with no points in between (a scale set for a whole calibration session). */
  exact?: boolean
}

/**
 * Boolean scale configuration
 * Simple Yes/No toggle for attributes like Clean Cup and Uniform Cup
 */
export interface BooleanScale {
  type: 'boolean'
  trueLabel?: string   // Label for true value (default: "Yes")
  falseLabel?: string  // Label for false value (default: "No")
  trueValue?: number   // Numeric value for true (default: 10 for SCA compatibility)
  falseValue?: number  // Numeric value for false (default: 0)
}

/**
 * Attribute scale - union type supporting numeric, wording, and boolean scales
 */
export type AttributeScaleType = NumericScale | WordingScale | BooleanScale

// ========================================
// ATTRIBUTE CONFIGURATION
// ========================================

/**
 * Validation rule for cupping attribute
 */
export interface AttributeValidationRule {
  type: 'minimum' | 'range' // Minimum score (>=) or range (between)
  min_value: number // Minimum acceptable value
  max_value?: number // Maximum acceptable value (only for range type)
}

/**
 * Cupping attribute with flexible scale configuration
 */
export interface CuppingAttribute {
  attribute: string // Attribute name (e.g., "Fragrance/Aroma", "Flavor")
  abbreviation?: string // Short form for printing (e.g., "Frag", "Dolç", "Acid") - 4-5 chars max
  scale: AttributeScaleType // Either numeric or wording scale
  min_score?: number // Deprecated - use validation_rule instead
  validation_rule?: AttributeValidationRule // Optional validation rule for acceptable scores
  weight?: number // Optional weight for weighted scoring
  is_required?: boolean // Whether this attribute must be scored
}

// ========================================
// SCALE TEMPLATES
// ========================================

/**
 * Reusable scale template
 * Can be applied to multiple attributes
 */
export interface ScaleTemplate {
  id: string
  name: string
  description: string
  scale: AttributeScaleType
  category: 'standard' | 'regional' | 'custom'
  is_system?: boolean // Whether this is a system-provided template
}

// ========================================
// PREDEFINED SCALE TEMPLATES
// ========================================

/**
 * SCA Standard 10-point numeric scale
 */
export const SCA_NUMERIC_SCALE: ScaleTemplate = {
  id: 'sca-numeric-10',
  name: 'SCA Numeric (1-10)',
  description: 'Standard SCA 10-point numeric scale with 0.25 increments',
  scale: {
    type: 'numeric',
    min: 1,
    max: 10,
    increment: 0.25
  },
  category: 'standard',
  is_system: true
}

/**
 * SCA 7-level wording scale for Fragrance/Aroma, Acidity, Body, Sweetness
 */
export const SCA_WORDING_7_LEVEL: ScaleTemplate = {
  id: 'sca-wording-7',
  name: 'SCA 7-Level Wording',
  description: '7-level wording scale used for Fragrance/Aroma, Acidity, Body, Sweetness',
  scale: {
    type: 'wording',
    options: [
      { label: 'Outstanding', value: 10, display_order: 0 },
      { label: 'Special', value: 9, display_order: 1 },
      { label: 'Good', value: 7, display_order: 2 },
      { label: 'Notable', value: 6, display_order: 3 },
      { label: 'Medium', value: 5, display_order: 4 },
      { label: 'Not Notable', value: 3, display_order: 5 },
      { label: 'Poor/Flat', value: 1, display_order: 6 }
    ]
  },
  category: 'standard',
  is_system: true
}

/**
 * Brazil 7-level wording scale for general attributes
 */
export const BRAZIL_WORDING_7_LEVEL: ScaleTemplate = {
  id: 'brazil-wording-7',
  name: 'Brazil 7-Level Wording',
  description: 'Traditional Brazilian 7-level wording scale for cupping attributes',
  scale: {
    type: 'wording',
    options: [
      { label: 'Outstanding', value: 7, display_order: 0 },
      { label: 'Excellent', value: 6, display_order: 1 },
      { label: 'Very Good', value: 5, display_order: 2 },
      { label: 'Good', value: 4, display_order: 3 },
      { label: 'Fair', value: 3, display_order: 4 },
      { label: 'Below Average', value: 2, display_order: 5 },
      { label: 'Poor', value: 1, display_order: 6 }
    ]
  },
  category: 'regional',
  is_system: true
}

/**
 * Brazil Traditional 10-level Flavor wording scale
 */
export const BRAZIL_FLAVOR_10_LEVEL: ScaleTemplate = {
  id: 'brazil-flavor-10',
  name: 'Brazil Flavor (10-Level)',
  description: 'Traditional Brazilian 10-level flavor classification',
  scale: {
    type: 'wording',
    options: [
      { label: 'Special', value: 10, display_order: 0 },
      { label: 'S.Soft', value: 9, display_order: 1 },
      { label: 'Soft', value: 8, display_order: 2 },
      { label: 'Softish', value: 7, display_order: 3 },
      { label: 'Hard', value: 6, display_order: 4 },
      { label: 'Hardish', value: 5, display_order: 5 },
      { label: 'Rioy', value: 4, display_order: 6 },
      { label: 'Rioy/Rio', value: 3, display_order: 7 },
      { label: 'Rio', value: 2, display_order: 8 },
      { label: 'Strong Rio', value: 1, display_order: 9 }
    ]
  },
  category: 'regional',
  is_system: true
}

/**
 * COE 5-point numeric scale
 */
export const COE_NUMERIC_SCALE: ScaleTemplate = {
  id: 'coe-numeric-5',
  name: 'COE Numeric (1-5)',
  description: 'Cup of Excellence 5-point numeric scale',
  scale: {
    type: 'numeric',
    min: 1,
    max: 5,
    increment: 0.25
  },
  category: 'standard',
  is_system: true
}

/**
 * Simple 7-point numeric scale
 */
export const NUMERIC_7_SCALE: ScaleTemplate = {
  id: 'numeric-7',
  name: 'Numeric (1-7)',
  description: '7-point numeric scale with 0.25 increments',
  scale: {
    type: 'numeric',
    min: 1,
    max: 7,
    increment: 0.25
  },
  category: 'standard',
  is_system: true
}

/**
 * Simple 5-point numeric scale
 */
export const NUMERIC_5_SCALE: ScaleTemplate = {
  id: 'numeric-5',
  name: 'Numeric (1-5)',
  description: '5-point numeric scale with 0.25 increments',
  scale: {
    type: 'numeric',
    min: 1,
    max: 5,
    increment: 0.25
  },
  category: 'standard',
  is_system: true
}

/**
 * Boolean Yes/No scale
 * For attributes like Clean Cup and Uniform Cup
 */
export const BOOLEAN_YES_NO_SCALE: ScaleTemplate = {
  id: 'boolean-yes-no',
  name: 'Yes/No',
  description: 'Simple Yes/No toggle for pass/fail attributes like Clean Cup and Uniform Cup',
  scale: {
    type: 'boolean',
    trueLabel: 'Yes',
    falseLabel: 'No',
    trueValue: 10,
    falseValue: 0
  },
  category: 'standard',
  is_system: true
}

/**
 * All predefined scale templates
 */
export const PREDEFINED_SCALE_TEMPLATES: ScaleTemplate[] = [
  SCA_NUMERIC_SCALE,
  SCA_WORDING_7_LEVEL,
  BRAZIL_WORDING_7_LEVEL,
  BRAZIL_FLAVOR_10_LEVEL,
  COE_NUMERIC_SCALE,
  NUMERIC_7_SCALE,
  NUMERIC_5_SCALE,
  BOOLEAN_YES_NO_SCALE
]

// ========================================
// HELPER FUNCTIONS
// ========================================

/**
 * Get minimum value for an attribute scale
 */
export function getScaleMinValue(scale: AttributeScaleType): number {
  if (scale.type === 'numeric') {
    return scale.min
  }
  if (scale.type === 'boolean') {
    return scale.falseValue ?? 0
  }
  // For wording scales, return the minimum value from options
  return Math.min(...scale.options.map(o => o.value))
}

/**
 * Get maximum value for an attribute scale
 */
export function getScaleMaxValue(scale: AttributeScaleType): number {
  if (scale.type === 'numeric') {
    return scale.max
  }
  if (scale.type === 'boolean') {
    return scale.trueValue ?? 10
  }
  // For wording scales, return the maximum value from options
  return Math.max(...scale.options.map(o => o.value))
}

/**
 * Get all valid values for an attribute scale
 */
export function getScaleValidValues(scale: AttributeScaleType): number[] {
  if (scale.type === 'numeric') {
    const values: number[] = []
    for (let v = scale.min; v <= scale.max; v += scale.increment) {
      // Round to avoid floating point issues
      values.push(Math.round(v * 100) / 100)
    }
    return values
  }
  if (scale.type === 'boolean') {
    return [scale.falseValue ?? 0, scale.trueValue ?? 10]
  }
  // For wording scales, return all option values
  return scale.options.map(o => o.value).sort((a, b) => b - a)
}

/** Scores are typed to the quarter point. */
export const SCORE_GRAIN = 0.25

/**
 * The step a cupper scores an attribute in: a quarter point, or the scale's
 * own step when that is finer. A scale counted per cup (sweetness 0–10 in
 * twos) keeps its own step; yes / no has none. An exact scale keeps its own
 * step, and an exact word scale has none: its words only.
 */
export function scoreStep(scale: AttributeScaleType): number | null {
  if (scale.type === 'boolean') return null
  if (scale.exact) return scale.type === 'numeric' ? scale.increment : null
  if (scale.type === 'numeric') return scale.increment > 1 ? scale.increment : Math.min(scale.increment, SCORE_GRAIN)
  return SCORE_GRAIN
}

/**
 * The values a cupper can pick for an attribute, low to high: every step
 * (see scoreStep) from the lowest to the highest value of the scale, with the
 * scale's own values (a word scale's words) kept even when they fall between
 * steps.
 */
export function scoreValues(scale: AttributeScaleType): number[] {
  const own = getScaleValidValues(scale)
  const step = scoreStep(scale)
  if (step === null || own.length === 0) return [...own].sort((a, b) => a - b)
  const round4 = (n: number) => Math.round(n * 10000) / 10000
  const lo = Math.min(...own)
  const hi = Math.max(...own)
  const out = new Set(own.map(round4))
  for (let k = 0; lo + k * step <= hi + 1e-9; k++) out.add(round4(lo + k * step))
  return [...out].sort((a, b) => a - b)
}

/** The pickable value nearest to `v`: a typed number lands on the scale, clamped to its ends. */
export function snapScore(scale: AttributeScaleType, v: number): number {
  const values = scoreValues(scale)
  return values.reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) - 1e-9 ? x : best), values[0])
}

/**
 * Validate a score against an attribute scale
 */
export function isValidScore(score: number, scale: AttributeScaleType): boolean {
  const validValues = getScaleValidValues(scale)
  // Allow for small floating point errors
  return validValues.some(v => Math.abs(v - score) < 0.01)
}

/**
 * Get the label for a score in a wording or boolean scale
 */
export function getScoreLabel(score: number, scale: AttributeScaleType): string | null {
  if (scale.type === 'numeric') {
    return score.toString()
  }
  if (scale.type === 'boolean') {
    const trueVal = scale.trueValue ?? 10
    const falseVal = scale.falseValue ?? 0
    if (Math.abs(score - trueVal) < 0.01) {
      return scale.trueLabel ?? 'Yes'
    }
    if (Math.abs(score - falseVal) < 0.01) {
      return scale.falseLabel ?? 'No'
    }
    return null
  }
  const option = scale.options.find(o => Math.abs(o.value - score) < 0.01)
  return option ? option.label : null
}

/**
 * Get the numeric value for a label in a wording scale
 */
export function getLabelValue(label: string, scale: WordingScale): number | null {
  const option = scale.options.find(o => o.label === label)
  return option ? option.value : null
}

/**
 * Validate scale configuration
 */
export function validateScale(scale: AttributeScaleType): { valid: boolean; error?: string } {
  if (scale.type === 'numeric') {
    if (scale.min >= scale.max) {
      return { valid: false, error: 'Minimum must be less than maximum' }
    }
    if (scale.increment <= 0) {
      return { valid: false, error: 'Increment must be greater than 0' }
    }
    if (scale.increment >= (scale.max - scale.min)) {
      return { valid: false, error: 'Increment must be less than the scale range' }
    }
    return { valid: true }
  }

  if (scale.type === 'boolean') {
    // Boolean scales are always valid
    return { valid: true }
  }

  // Wording scale validation
  if (scale.options.length === 0) {
    return { valid: false, error: 'At least one option is required' }
  }

  // Check for duplicate labels
  const labels = scale.options.map(o => o.label.toLowerCase())
  if (new Set(labels).size !== labels.length) {
    return { valid: false, error: 'Duplicate labels are not allowed' }
  }

  // Check for duplicate values
  const values = scale.options.map(o => o.value)
  if (new Set(values).size !== values.length) {
    return { valid: false, error: 'Duplicate values are not allowed' }
  }

  // Check for duplicate display orders
  const orders = scale.options.map(o => o.display_order)
  if (new Set(orders).size !== orders.length) {
    return { valid: false, error: 'Duplicate display orders are not allowed' }
  }

  return { valid: true }
}

/**
 * Create a custom numeric scale
 */
export function createNumericScale(min: number, max: number, increment: number): NumericScale {
  return {
    type: 'numeric',
    min,
    max,
    increment
  }
}

/**
 * Create a custom wording scale
 */
export function createWordingScale(options: Omit<WordingScaleOption, 'display_order'>[]): WordingScale {
  return {
    type: 'wording',
    options: options.map((option, index) => ({
      ...option,
      display_order: index
    }))
  }
}

/**
 * Create a boolean scale
 */
export function createBooleanScale(
  trueLabel: string = 'Yes',
  falseLabel: string = 'No',
  trueValue: number = 10,
  falseValue: number = 0
): BooleanScale {
  return {
    type: 'boolean',
    trueLabel,
    falseLabel,
    trueValue,
    falseValue
  }
}

/**
 * Clone a scale template with a new name
 */
export function cloneScaleTemplate(
  template: ScaleTemplate,
  newName: string,
  newDescription?: string
): ScaleTemplate {
  return {
    ...template,
    id: `custom-${Date.now()}`,
    name: newName,
    description: newDescription || template.description,
    category: 'custom',
    is_system: false
  }
}

/**
 * Format validation rule for display
 * Returns human-readable text like ">=4 (Good)" or ">=7" or "4-6 (Good to Excellent)"
 */
export function formatValidationRule(
  rule: AttributeValidationRule,
  scale: AttributeScaleType
): string {
  if (rule.type === 'minimum') {
    // Minimum constraint (>=)
    const label = getScoreLabel(rule.min_value, scale)
    if (scale.type === 'wording' && label) {
      return `>=${rule.min_value} (${label})`
    }
    return `>=${rule.min_value}`
  } else {
    // Range constraint (between)
    const minLabel = getScoreLabel(rule.min_value, scale)
    const maxLabel = rule.max_value !== undefined ? getScoreLabel(rule.max_value, scale) : null

    if (scale.type === 'wording' && minLabel && maxLabel) {
      return `${rule.min_value}-${rule.max_value} (${minLabel} to ${maxLabel})`
    }
    return `${rule.min_value}-${rule.max_value}`
  }
}

/**
 * Validate a score against an attribute's validation rule
 */
export function validateScoreAgainstRule(
  score: number,
  rule: AttributeValidationRule
): { valid: boolean; error?: string } {
  if (rule.type === 'minimum') {
    if (score < rule.min_value) {
      return {
        valid: false,
        error: `Score must be at least ${rule.min_value}`
      }
    }
  } else if (rule.type === 'range') {
    if (score < rule.min_value || (rule.max_value !== undefined && score > rule.max_value)) {
      return {
        valid: false,
        error: `Score must be between ${rule.min_value} and ${rule.max_value}`
      }
    }
  }
  return { valid: true }
}
