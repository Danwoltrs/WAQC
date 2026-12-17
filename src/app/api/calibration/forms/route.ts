import { NextResponse } from 'next/server'
import { builtinForms, formFromQualityTemplate } from '@/lib/calibration/forms'
import { db, handle, json, requireStaff } from '@/lib/calibration/server'

export const dynamic = 'force-dynamic'

/**
 * GET: the cupping forms a session can use. The built-in forms, then every
 * active quality template that defines cupping attributes (a client's own
 * spec, e.g. calibrating on Dunkin's form). Private per-client copies are
 * left out, as in the other template pickers.
 */
export const GET = handle('list forms', async () => {
  const staff = await requireStaff()
  if (staff instanceof NextResponse) return staff
  const { data, error } = await db()
    .from('quality_templates')
    .select('id, name_en, parameters')
    .eq('is_active', true)
    .eq('is_client_variant', false)
    .order('name_en')
    .limit(500)
  if (error) throw new Error(error.message)
  const templates = (data ?? [])
    .map((t: any) => formFromQualityTemplate({ id: t.id, name: t.name_en ?? 'Quality', parameters: t.parameters }))
    .filter(Boolean)
  const forms = [...builtinForms(), ...templates].map((f) => ({
    source: f!.source,
    source_id: f!.source_id,
    name: f!.name,
    attributes: f!.attributes.map((a) => ({ attribute: a.attribute, scale: a.scale })),
    defects: f!.defects.map((d) => d.name),
  }))
  return json({ forms })
})
