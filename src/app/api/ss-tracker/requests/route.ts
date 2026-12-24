import { NextRequest, NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod/v4'
import { createClient } from '@/lib/supabase-server'
import { canUserManageSample, isStaffSampleManager } from '@/lib/auth/sample-access'
import { labWriteBlock, loadLabScope, readsAllLabs, resolveLabView } from '@/lib/auth/lab-scope'
import { todayInBrazil } from '@/lib/ss-tracker/dates'
import { loadTrackerRows } from '@/lib/ss-tracker/load'
import { cleanAddresses, cleanRecipients, draftRequest, pickRows, sendRequest, type RequestSent } from '@/lib/ss-tracker/send'

const admin = () =>
  createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )

// Only what the sender chooses. Rows, counts and the email body are read and built on the server.
const bodySchema = z.object({
  action: z.enum(['preview', 'send']),
  kind: z.enum(['stuffing', 'send_ss']),
  rowKeys: z.array(z.string()),
  lang: z.enum(['en', 'pt']).optional(),
  to: z.array(z.string()).optional(),
  cc: z.array(z.string()).optional(),
  subject: z.string().optional(),
})

/**
 * POST /api/ss-tracker/requests?lab=<id>
 * Preview or send a stuffing-date / send-the-SS request to one shipper for some tracker rows.
 * Sample managers only, in their own lab view (another lab's view is read-only). The rows are re-read
 * with the service role, so nothing about them is taken from the body; a send checks every row's PSS
 * against the caller's lab and goes out from the QC mailbox on their behalf, head office copied.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    // The service role reads and sends from here on: a portal account never gets this far.
    if (!(await isStaffSampleManager(supabase as any, user.id))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'invalid_body' }, { status: 400 })
    const body = parsed.data

    const scope = await loadLabScope(supabase as any, user.id)
    const view = resolveLabView(scope, request.nextUrl.searchParams.get('lab'))
    if (view.readOnly) {
      return NextResponse.json({ error: 'This laboratory can be viewed from here, not changed' }, { status: 403 })
    }

    const db = admin()
    const today = todayInBrazil(new Date())
    // A lab user confined to their own lab loads no other lab's rows, so another lab's row key is unknown.
    const loaded = await loadTrackerRows(db, { labId: view.labId, confined: !readsAllLabs(scope), today })
    const picked = pickRows(loaded, body.rowKeys)
    if ('error' in picked) return NextResponse.json({ error: picked.error }, { status: 400 })
    const rows = picked.rows

    if (body.action === 'send') {
      // A row's PSS may be of another lab (a shared contract's history): the caller must be able to write it.
      for (const sampleId of new Set(rows.map((r) => r.pssSampleId))) {
        const blocked = await labWriteBlock(supabase as any, user.id, sampleId)
        if (blocked || !(await canUserManageSample(supabase as any, user.id, sampleId)).allowed) {
          return NextResponse.json({ error: blocked ?? 'Forbidden' }, { status: 403 })
        }
      }
    }

    const { data: profile } = await (db as any)
      .from('profiles')
      .select('full_name, email, email_signature_html')
      .eq('id', user.id)
      .single()
    const senderEmail: string | undefined = profile?.email || user.email || undefined
    const senderName: string | undefined = profile?.full_name || senderEmail || undefined
    // The greeting follows the To that goes out (on a preview: the To the composer shows), cleaned as
    // cleanRecipients cleans it. Without a To posted, the ticked contacts are the To.
    const draft = await draftRequest(db, rows, body.kind, {
      lang: body.lang,
      signatureHtml: profile?.email_signature_html ?? null,
      today,
      to: body.to ? cleanAddresses(body.to) : undefined,
    })
    if (body.action === 'preview') return NextResponse.json(draft)

    const recipients = cleanRecipients(body.to ?? draft.to, body.cc ?? draft.cc)
    if ('error' in recipients) return NextResponse.json(recipients, { status: 400 })

    let sent: RequestSent
    try {
      sent = await sendRequest(db, draft, rows, {
        to: recipients.to, cc: recipients.cc, subject: body.subject ?? '', userId: user.id, senderEmail, senderName,
      })
    } catch (err) {
      // Nothing went out and nothing was logged.
      console.error('[ss-tracker] request send failed:', err)
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Send failed' }, { status: 502 })
    }
    return NextResponse.json({
      ok: true, batchId: sent.batchId, nth: draft.nth, ...(sent.logError ? { logError: sent.logError } : {}),
    })
  } catch (error) {
    console.error('[ss-tracker] request failed:', error)
    return NextResponse.json({ error: 'Could not prepare the request' }, { status: 500 })
  }
}
