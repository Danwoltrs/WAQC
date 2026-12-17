import { applyMainScale, builtinForm, cleanMainScale, formFromQualityTemplate } from './forms'
import { COMPANY_ROLES, type CalibrationForm, type CompanyRole } from './types'
import { cleanText, type Db } from './server'

/**
 * The cupping form a request names: a built-in form or a quality template,
 * frozen now, with the session's main scale applied when it has one. Null
 * when the form cannot be found or the scale is not one we can cup with.
 */
export async function resolveForm(d: Db, raw: unknown): Promise<CalibrationForm | null> {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const main = r.main_scale == null ? null : cleanMainScale(r.main_scale)
  if (r.main_scale != null && !main) return null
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
  return form ? applyMainScale(form, main) : null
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

