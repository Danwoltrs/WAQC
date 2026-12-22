import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase-server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { CVA_SESSION_TYPE, excludeCvaScores, excludeCvaSessions } from '@/lib/cupping-protocol-scope'
import { selectInChunks } from '@/lib/supabase-in-chunks'
import { isGradingFinalized } from '@/lib/cupping/awaiting-grading'
import { preCertificateLockedIds } from '@/lib/pre-certificate-lock'
import { loadCardTables, type CardTable } from '@/lib/cupping/card-table'
import { loadWaitingCvaSessionId } from '@/lib/cupping/waiting-cva-session'
import { scoreLockFor } from '@/lib/cupping/score-lock'
import { resolveSampleSpecs } from '@/lib/quality-spec/resolve'
import type { ResolvedSpec } from '@/lib/quality-spec/types'

// Create admin client with service role key (bypasses RLS)
// This is needed because RLS on cupping_sessions has complex JSONB checks
const supabaseAdmin = createSupabaseClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }
)

/**
 * `quality_spec` as the grading and cupping pages read it (the shape the live
 * client_qualities embed used to return), filled from the lot's spec version.
 */
function qualitySpecPayload(spec: ResolvedSpec | undefined) {
  if (!spec) return null
  return {
    id: spec.id,
    custom_name: spec.custom_name,
    template_id: spec.template_id,
    cups_per_sample: spec.cups_per_sample,
    custom_parameters: spec.custom_parameters,
    template: spec.template
      ? { id: spec.template.id, name_en: spec.template.name_en, parameters: spec.template.parameters }
      : null,
  }
}

/**
 * GET /api/cupping/my-samples
 * Get samples assigned to the current user through cupping sessions
 *
 * Only returns samples where:
 * 1. User is in cupping_sessions.cupper_ids
 * 2. Session status is 'active' or 'review'
 * 3. Sample is in 'analysis' or 'review' workflow stage, and still needs this
 *    surface's half: the cupping page drops 'review' lots (cupping finalized),
 *    the grading page drops lots whose grading is finalized
 * 4. Sample is a lab unit (lab_source_sample_id IS NULL) — a contract sibling
 *    shares the lab unit's cupping and is never cupped itself
 *
 * Query params:
 * - include_completed: 'true' to also include samples where user has already submitted scores
 * - session_status: 'active' | 'review' | 'all' (default: 'all' active + review)
 * - surface: 'grading' to ALSO walk the caller's specialty (CVA) sessions. The
 *   grading table serves both protocols — a specialty lot is graded like any
 *   other — but assignment puts it on a CVA roster, which the commodity walk
 *   below excludes on purpose. Without this flag (the cupping page) specialty
 *   lots stay off the commodity attribute grid.
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()

    // Check authentication
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const searchParams = request.nextUrl.searchParams
    const includeCompleted = searchParams.get('include_completed') === 'true'
    const sessionStatus = searchParams.get('session_status') || 'all'
    const gradingSurface = searchParams.get('surface') === 'grading'

    // Get user profile to check if they are a cupper
    // Note: is_cupper and is_master_cupper may not be in TypeScript types yet (new migration)
    const { data: profile, error: profileError } = await (supabase as any)
      .from('profiles')
      .select('id, is_q_grader, is_master_cupper, laboratory_id, qc_role')
      .eq('id', user.id)
      .single()

    if (profileError || !profile) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 })
    }

    // A user can cup if they are:
    // 1. A Q grader
    // 2. A master cupper
    // 3. Have a cupper-related qc_role (lab_personnel, lab_manager, lab_admin, cupper)
    const canCup = profile.is_q_grader ||
                   profile.is_master_cupper ||
                   ['lab_personnel', 'lab_manager', 'lab_admin', 'cupper'].includes(profile.qc_role)

    // The phone screen's "Specialty lots" link. Never fails the queue.
    let specialtySessionId: string | null = null
    if (!gradingSurface) {
      try {
        specialtySessionId = await loadWaitingCvaSessionId(supabaseAdmin, user.id, new Date())
      } catch (err) {
        console.error('Error finding waiting specialty session:', err)
      }
    }

    // For now, we don't restrict access based on cupper status
    // The key restriction is whether they are assigned to a cupping session
    // If someone is assigned to a session, they can see those samples regardless of role

    // Build status filter
    let statusFilter: string[]
    if (sessionStatus === 'active') {
      statusFilter = ['active']
    } else if (sessionStatus === 'review') {
      statusFilter = ['review']
    } else {
      statusFilter = ['active', 'review']
    }

    // Get cupping sessions where this user is assigned
    // Use admin client to bypass RLS - we filter by user.id in the contains query
    // Use .filter() with 'cs' for JSONB array contains (avoids incorrect format from .contains())
    // Commodity sessions only — the specialty (CVA) journey has its own roster
    // endpoint, and its samples must not land in the commodity attribute grid.
    const { data: sessions, error: sessionsError } = await excludeCvaSessions((supabaseAdmin as any)
      .from('cupping_sessions')
      .select(`
        id,
        sample_ids,
        cupper_ids,
        status,
        session_type,
        session_date,
        laboratory_id,
        min_cuppers_required,
        allow_single_cupper,
        cupper_completion,
        discrepancy_detected,
        validated_by,
        validated_at,
        finalized_by,
        finalized_at
      `)
      .in('status', statusFilter))
      .filter('cupper_ids', 'cs', JSON.stringify([user.id]))

    if (sessionsError) {
      console.error('Error fetching cupping sessions:', sessionsError)
      return NextResponse.json({ error: 'Failed to fetch sessions' }, { status: 500 })
    }

    // The grading queue: specialty lots too. Their roster is born 'setup' at
    // assignment (samples-assigned/route.ts) and may never leave that status,
    // so the commodity status filter above does not apply to it.
    let allSessions: any[] = sessions ?? []
    if (gradingSurface) {
      const { data: cvaSessions, error: cvaSessionsError } = await (supabaseAdmin as any)
        .from('cupping_sessions')
        .select('id, sample_ids, cupper_ids, status, session_type, session_date, laboratory_id')
        .eq('session_type', CVA_SESSION_TYPE)
        .in('status', ['setup', 'active', 'review'])
        .filter('cupper_ids', 'cs', JSON.stringify([user.id]))
      if (cvaSessionsError) {
        console.error('Error fetching specialty sessions:', cvaSessionsError)
        return NextResponse.json({ error: 'Failed to fetch sessions' }, { status: 500 })
      }
      allSessions = [...allSessions, ...(cvaSessions ?? [])]
    }

    if (allSessions.length === 0) {
      return NextResponse.json({
        samples: [],
        sessions: [],
        specialty_session_id: specialtySessionId,
        message: 'No active cupping sessions assigned'
      })
    }

    // Collect all sample IDs from sessions
    const allSampleIds = new Set<string>()
    const sampleSessionMap = new Map<string, string[]>() // sample_id -> session_ids

    for (const session of allSessions) {
      if (session.sample_ids && Array.isArray(session.sample_ids)) {
        for (const sampleId of session.sample_ids) {
          allSampleIds.add(sampleId)
          if (!sampleSessionMap.has(sampleId)) {
            sampleSessionMap.set(sampleId, [])
          }
          sampleSessionMap.get(sampleId)!.push(session.id)
        }
      }
    }

    if (allSampleIds.size === 0) {
      return NextResponse.json({
        samples: [],
        sessions: allSessions,
        specialty_session_id: specialtySessionId,
        message: 'No samples in assigned sessions'
      })
    }

    // Get sample details for all assigned samples
    // Use admin client to bypass RLS - samples have lab-specific access rules
    // Include samples in 'analysis' stage OR 'review' stage (review samples may still need grading)
    // Exclude soft-deleted samples (deleted_at is set on soft delete)
    // Chunked: the id list grows with every session the user is on and this
    // select is wide, so a single .in() eventually blows the request-URI limit
    // and the edge proxy answers a bare 400 — which emptied both the cupping
    // and the grading screen. See supabase-in-chunks.ts.
    const sampleIdList = Array.from(allSampleIds)
    const { data: samples, error: samplesError } = await selectInChunks<any>(
      sampleIdList,
      (chunk) => (supabaseAdmin as any)
      .from('samples')
      .select(`
        id,
        tracking_number,
        client_id,
        origin,
        sample_type,
        ico_number,
        container_nr,
        wolthers_contract_nr,
        exporter_sample_number,
        offer_number,
        exporter_legacy,
        exporter_id,
        laboratory_id,
        workflow_stage,
        status,
        quality_spec_id,
        created_at,
        locked,
        scanned_at,
        certificate_generated_at,
        client:companies!samples_client_id_fkey(id, name, company:name, fantasy_name),
        exporter:companies!samples_exporter_id_fkey(
          id,
          name
        ),
        laboratory:laboratories!samples_laboratory_id_fkey(id, name, code)
      `)
      .in('id', chunk)
      .in('workflow_stage', ['analysis', 'review'])
      .is('deleted_at', null)
      // Cup once, results shared: a lot covering N contracts is one lab unit
      // plus N-1 siblings that point at it. Only the lab unit is a cupping
      // unit — without this a 13-contract lot would ask for 13 cuppings.
      .is('lab_source_sample_id', null)
      .order('created_at', { ascending: true })
    )

    if (samplesError) {
      console.error('Error fetching samples:', samplesError)
      return NextResponse.json({ error: 'Failed to fetch samples' }, { status: 500 })
    }

    // The .order() above sorts within a chunk; re-sort the concatenation so the
    // route keeps handing back one oldest-first list, which is what the cupping
    // screen picks its opening sample from.
    samples?.sort((a: any, b: any) => String(a.created_at).localeCompare(String(b.created_at)))

    // Each queue lists only the lots that still need ITS half. Certifying takes
    // both a finalized cupping and a finalized grading, in either order:
    //   - the cupping queue drops a lot once its cupping is finalized (stage
    //     'review'), even while its grading is still missing;
    //   - the grading queue drops a lot once its grading is finalized, even
    //     while its cupping is still open. A lot in Review stays until it is
    //     decided: there a finalized grading certifies at once, so finalized
    //     and still in Review means the certificate step failed, and dropping
    //     it left the lot in no queue at all.
    let queue: any[] = samples ?? []
    if (gradingSurface) {
      const { data: assessmentRows } = await selectInChunks<any>(
        queue.map((s: any) => s.id),
        (chunk) => (supabaseAdmin as any)
          .from('quality_assessments')
          .select('sample_id, grading_finalized_at')
          .in('sample_id', chunk)
      )
      const graded = new Set(
        (assessmentRows ?? []).filter((r: any) => isGradingFinalized(r)).map((r: any) => r.sample_id)
      )
      queue = queue.filter((s: any) => s.workflow_stage === 'review' || !graded.has(s.id))
    } else {
      queue = queue.filter((s: any) => s.workflow_stage !== 'review')
    }

    // Get existing scores for this user to determine which samples are already scored
    const { data: existingScores, error: scoresError } = await selectInChunks<any>(
      sampleIdList,
      (chunk) => excludeCvaScores(supabase
        .from('cupping_scores')
        .select('sample_id, session_id, id')
        .eq('cupper_id', user.id)
        .in('sample_id', chunk)) as any
    )

    if (scoresError) {
      console.error('Error fetching existing scores:', scoresError)
    }

    // Build a set of scored sample IDs
    const scoredSampleIds = new Set(existingScores?.map(s => s.sample_id) || [])

    // Each lot's spec at its version (pinned, else in force on its contract
    // date), in one batched read for the whole queue. Never pinned here: only
    // the grading and cupping saves pin.
    const specs = await resolveSampleSpecs(queue.map((s: any) => s.id))

    // Whether the save route would refuse each lot's scores, for the whole queue.
    // The grading page saves no scores: it gets the content lock alone, without the reads.
    const preLocked = gradingSurface
      ? new Set<string>()
      : await preCertificateLockedIds(supabaseAdmin as any, queue.map((s: any) => s.id))

    // Each lot's table and its number there, read the way the card print reads
    // them, so the phone and the card agree. The grading page prints no cards.
    let tables = new Map<string, CardTable>()
    if (!gradingSurface) {
      try {
        tables = await loadCardTables(supabaseAdmin, queue.map((s: any) => s.id))
      } catch (tablesError) {
        console.error('Error fetching cupping tables:', tablesError)
        return NextResponse.json({ error: 'Failed to load cupping tables' }, { status: 500 })
      }
    }

    // Add scoring status to each sample
    const samplesWithStatus = queue.map((sample: any) => ({
      ...sample,
      quality_spec: qualitySpecPayload(specs.get(sample.id)),
      session_ids: sampleSessionMap.get(sample.id) || [],
      has_user_score: scoredSampleIds.has(sample.id),
      score_lock: scoreLockFor(sample, preLocked.has(sample.id)),
      card_table: tables.get(sample.id) ?? null,
      cupper_id: user.id // Include current user's ID for reference
    }))

    // Filter out completed samples if not requested
    const filteredSamples = includeCompleted
      ? samplesWithStatus
      : samplesWithStatus.filter((s: any) => !s.has_user_score)

    return NextResponse.json({
      samples: filteredSamples,
      sessions: allSessions,
      specialty_session_id: specialtySessionId,
      user_profile: {
        id: profile.id,
        is_cupper: canCup,
        is_q_grader: profile.is_q_grader || false,
        is_master_cupper: profile.is_master_cupper || false,
        laboratory_id: profile.laboratory_id,
        qc_role: profile.qc_role
      },
      stats: {
        total_assigned: queue.length,
        pending: filteredSamples.filter((s: any) => !s.has_user_score).length,
        scored: scoredSampleIds.size
      }
    })
  } catch (error) {
    console.error('Error in GET /api/cupping/my-samples:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
