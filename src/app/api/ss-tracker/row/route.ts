import { NextRequest, NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase-server'
import { canUserManageSample, isStaffSampleManager } from '@/lib/auth/sample-access'
import { labWriteBlock, loadLabScope, readsAllLabs, resolveLabView } from '@/lib/auth/lab-scope'
import { todayInBrazil } from '@/lib/ss-tracker/dates'
import { loadTrackerRows } from '@/lib/ss-tracker/load'
import { applyRowAction, RowActionRefused, rowActionSchema } from '@/lib/ss-tracker/row-actions'

const admin = () =>
  createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )

/** Null when the caller may change this sample, else the message for a 403. */
async function writeBlock(supabase: any, userId: string, sampleId: string): Promise<string | null> {
  const blocked = await labWriteBlock(supabase, userId, sampleId)
  if (blocked) return blocked
  return (await canUserManageSample(supabase, userId, sampleId)).allowed ? null : 'Forbidden'
}

/**
 * PATCH /api/ss-tracker/row?lab=<id>
 * One change on one tracker row: the confirmed stuffing date, the next step, close, reopen, or an
 * unlinked SS sample matched to the row's PSS. Sample managers only, in their own lab view (another
 * lab's view is read-only). The row is re-read on the server with the service role and its PSS (and the
 * SS of a match) checked against the caller's lab. Answers with the row as it reads after the change,
 * null once it no longer shows.
 */
export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    // The service role writes from here on: a portal account never gets this far.
    if (!(await isStaffSampleManager(supabase as any, user.id))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const parsed = rowActionSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'invalid_body' }, { status: 400 })
    const action = parsed.data

    const scope = await loadLabScope(supabase as any, user.id)
    const view = resolveLabView(scope, request.nextUrl.searchParams.get('lab'))
    if (view.readOnly) {
      return NextResponse.json({ error: 'This laboratory can be viewed from here, not changed' }, { status: 403 })
    }

    const db = admin()
    // A lab user confined to their own lab loads no other lab's rows, so another lab's row key is unknown.
    const opts = { labId: view.labId, confined: !readsAllLabs(scope), today: todayInBrazil(new Date()) }
    const row = (await loadTrackerRows(db, opts)).find((r) => r.rowKey === action.rowKey)
    if (!row) return NextResponse.json({ error: 'unknown_row' }, { status: 404 })

    // The row's PSS may be of another lab (a shared contract's history): the caller must be able to write it,
    // and the SS a match writes to as well.
    const sampleIds = action.action === 'match_ss' ? [row.pssSampleId, action.ssSampleId] : [row.pssSampleId]
    for (const sampleId of sampleIds) {
      const blocked = await writeBlock(supabase, user.id, sampleId)
      if (blocked) return NextResponse.json({ error: blocked }, { status: 403 })
    }

    try {
      await applyRowAction(db, row, action, user.id)
    } catch (err) {
      if (err instanceof RowActionRefused) return NextResponse.json({ error: err.code }, { status: 409 })
      throw err
    }

    const reloaded = (await loadTrackerRows(db, opts)).find((r) => r.rowKey === row.rowKey) ?? null
    return NextResponse.json({ ok: true, row: reloaded })
  } catch (error) {
    console.error('[ss-tracker] row change failed:', error)
    return NextResponse.json({ error: 'Could not save the change' }, { status: 500 })
  }
}
