// src/app/api/portal/me/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { accessKindForUser, type AccessKind } from '@/lib/auth/access-kind'
import { isUuid, portalServiceClient, staffViewAsBlock } from '@/lib/portal/qc-portal-gate'
import { buildExternalMe, type PortalMe } from '@/lib/portal/portal-me'
import { loadCompanyIdentity } from '@/lib/portal/invite-service'
import { companiesByHandle, companyHandle, isCompanyHandle, uniqueHandleFor } from '@/lib/portal/company-handle'
import { QC_VIEWS } from '@/lib/portal/qc-keys'
import { serverError } from '@/lib/portal/route-errors'
import { canManageClientPortal } from '@/lib/portal/staff-gate'

/**
 * Who is using the portal, and the companies and keys they have there. It
 * resolves the caller's kind itself instead of running requireQcPortal: it is
 * the call that tells the shell which companies exist.
 *
 * Staff open the portal as a client from the clients list or a client page
 * (`?company=`, the company id or its fantasy-name handle). Those who manage
 * client portals (canManageClientPortal) see it as the company admin would, Team page included; the Team page then uses
 * the client page's staff routes. Other staff see it read-only.
 */
export async function GET(request: NextRequest) {
  try {
    return await meHandler(request)
  } catch (error) {
    return serverError(error)
  }
}

async function meHandler(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const admin = portalServiceClient()
  let kind: AccessKind
  try {
    kind = await accessKindForUser(admin, user.id)
  } catch (err) {
    console.error('portal me: access kind failed', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Access check failed, please retry' }, { status: 503 })
  }

  if (kind === 'external') {
    const [profileRead, accessRead] = await Promise.all([
      admin.from('user_profiles').select('full_name, email, status').eq('id', user.id).maybeSingle(),
      admin
        .from('qc_portal_access')
        .select('company_id, views, capabilities, companies(id, name, fantasy_name, logo_url)')
        .eq('user_id', user.id),
    ])
    if (profileRead.error || accessRead.error) {
      console.error('portal me: read failed', profileRead.error?.message ?? accessRead.error?.message)
      return NextResponse.json({ error: 'Access check failed' }, { status: 500 })
    }
    const profile = profileRead.data
    const rows = accessRead.data
    if (profile?.status !== 'active') return NextResponse.json({ error: 'Your access is not active' }, { status: 403 })
    const me = buildExternalMe({ full_name: profile?.full_name ?? null, email: profile?.email ?? user.email ?? null }, rows ?? [])
    if (me.companies.length === 0) return NextResponse.json({ error: 'No QC portal access' }, { status: 403 })
    return NextResponse.json(me)
  }

  if (kind === 'staff') {
    // The address names the company by its id or by its fantasy name (a handle).
    const given = (request.nextUrl.searchParams.get('company') ?? '').trim()
    const raw = isUuid(given) ? given.toLowerCase() : companyHandle(given)
    if (!isUuid(raw) && !isCompanyHandle(raw)) {
      return NextResponse.json({ error: 'Open a client page and choose \u201cView as client\u201d.' }, { status: 400 })
    }
    // A confined laboratory never views a client's portal: it shows every lab's certificates.
    const blocked = await staffViewAsBlock(admin, user.id)
    if (blocked) return NextResponse.json({ error: blocked.error }, { status: blocked.status })
    let companyId = raw
    if (!isUuid(raw)) {
      const ids = await companiesByHandle(admin, raw)
      if (ids.length === 0) return NextResponse.json({ error: 'Company not found' }, { status: 404 })
      if (ids.length > 1) {
        return NextResponse.json(
          { error: 'More than one client goes by this name. Open the portal from the client page.' },
          { status: 400 },
        )
      }
      companyId = ids[0]
    }
    const identity = await loadCompanyIdentity(admin, companyId)
    if (!identity) return NextResponse.json({ error: 'Company not found' }, { status: 404 })
    const handle = isUuid(raw) ? await uniqueHandleFor(admin, companyId, identity.name) : raw
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('full_name, email, qc_role, is_global_admin')
      .eq('id', user.id)
      .maybeSingle()
    if (profileError) console.error('portal me: staff profile read failed', profileError.message)
    const me: PortalMe = {
      kind: 'staff',
      fullName: profile?.full_name ?? null,
      email: profile?.email ?? user.email ?? null,
      companies: [{
        id: companyId,
        name: identity.name,
        handle,
        logoUrl: identity.logoUrl,
        keys: { views: [...QC_VIEWS], capabilities: [] },
        isCompanyAdmin: !profileError && canManageClientPortal(profile ?? null),
      }],
      viewAs: true,
    }
    return NextResponse.json(me)
  }

  return NextResponse.json({ error: 'No access' }, { status: 403 })
}
