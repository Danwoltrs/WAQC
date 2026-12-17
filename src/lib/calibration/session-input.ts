import { adaptForm, builtinForm, cleanChanges, cleanScale, cleanScales, formFromQualityTemplate } from './forms'
import { COMPANY_ROLES, type CalibrationForm, type CompanyRole, type ScaleChoice } from './types'
import { cleanText, type Db } from './server'

/** The scales a setup sent: one per attribute, or the old single scale for a list of attributes. */
function requestedScales(r: Record<string, unknown>): ScaleChoice[] | null {
  if (r.scales != null) return cleanScales(r.scales)
  const main = r.main_scale
  if (main == null) return []
  const m = typeof main === 'object' ? (main as Record<string, unknown>) : {}
  const scale = cleanScale(m.scale)
  if (!scale || !Array.isArray(m.attributes)) return null
  return m.attributes.filter((a): a is string => typeof a === 'string' && !!a.trim()).map((attribute) => ({ attribute, scale }))
}

/**
 * The cupping form a request names: a built-in form or a quality template,
 * frozen now, as the setup changed it (scales, attributes left out or
 * added). Null when the form cannot be found or a change cannot be used.
 */
export async function resolveForm(d: Db, raw: unknown): Promise<CalibrationForm | null> {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const scales = requestedScales(r)
  const changes = scales ? cleanChanges({ scales, removed: r.removed, added: r.added }) : null
  if (!changes) return null
  const id = typeof r.source_id === 'string' ? r.source_id : ''
  let form: CalibrationForm | null
  if (r.source === 'quality_template') {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null
    const { data } = await d.from('quality_templates').select('id, name_en, parameters').eq('id', id).maybeSingle()
    if (!data) return null
    form = formFromQualityTemplate({ id: data.id, name: data.name_en ?? 'Quality', parameters: data.parameters })
  } else {
    form = builtinForm(id || 'sca-standard')
  }
  return form ? adaptForm(form, changes) : null
}

export function cleanCompanies(raw: unknown): { company_id: string | null; name: string; role: CompanyRole; display_order: number }[] {
  if (!Array.isArray(raw)) return []
  const out: { company_id: string | null; name: string; role: CompanyRole; display_order: number }[] = []
  const seen = new Set<string>()
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue
    const c = item as Record<string, unknown>
    const name = cleanText(c.name, 120)
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const role = (COMPANY_ROLES as readonly string[]).includes(String(c.role)) ? (c.role as CompanyRole) : 'other'
    const companyId = typeof c.company_id === 'string' && /^[0-9a-f-]{36}$/i.test(c.company_id) ? c.company_id : null
    out.push({ company_id: companyId, name, role, display_order: out.length })
  }
  return out
}

