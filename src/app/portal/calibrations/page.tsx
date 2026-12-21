'use client'
import { useEffect, useState } from 'react'
import type { Locale } from '@/lib/calibration/types'
import type { PortalCalibrationRow } from '@/lib/calibration/portal'
import { PortalSessionEnded } from '@/lib/portal/portal-fetch'
import { PortalNotice, usePortal } from '@/components/portal/portal-context'
import { PINNED_TH, PORTAL_TABLE_BOX } from '@/components/portal/portal-bar'

const th = `${PINNED_TH} px-1.5 py-2 text-left text-[11px] font-medium uppercase tracking-[0.04em] text-black/40 border-b-[0.5px] border-black/10`
const td = 'px-1.5 py-[9px] border-b-[0.5px] border-black/10'

const LANGS: { value: Locale; label: string }[] = [
  { value: 'en', label: 'EN' }, { value: 'pt', label: 'PT' }, { value: 'zh', label: '中文' }, { value: 'ja', label: '日本語' },
]

function day(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function Row({ row, companyId }: { row: PortalCalibrationRow; companyId: string }) {
  const [lang, setLang] = useState<Locale>(row.default_locale)
  const href = `/api/portal/calibrations/${row.id}/report?company=${companyId}&lang=${lang}`
  return (
    <tr>
      <td className={td}>{day(row.session_date)}</td>
      <td className={`${td} font-semibold`}>{row.title}</td>
      <td className={td}>{row.location ?? '—'}</td>
      <td className={td}>{row.lots}</td>
      <td className={td}>{row.cuppers}</td>
      <td className={td}>
        <span className="inline-flex items-center gap-2">
          <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#556b2f] hover:underline">Report PDF</a>
          <select aria-label="Report language" value={lang} onChange={(e) => setLang(e.target.value as Locale)}
            className="rounded-[6px] border-[0.5px] border-black/10 bg-white px-1.5 py-0.5 text-xs">
            {LANGS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
        </span>
      </td>
    </tr>
  )
}

export default function PortalCalibrationsPage() {
  const { fetch: portalFetch, company } = usePortal()
  const [loaded, setLoaded] = useState<{ companyId: string; rows: PortalCalibrationRow[] } | null>(null)
  const [failedFor, setFailedFor] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const companyId = company.id
    ;(async () => {
      try {
        const res = await portalFetch('/api/portal/calibrations')
        if (!active) return
        if (!res.ok) { setFailedFor(companyId); return }
        const d = (await res.json()) as { calibrations: PortalCalibrationRow[] }
        if (!active) return
        setFailedFor(null)
        setLoaded({ companyId, rows: d.calibrations })
      } catch (e) {
        if (e instanceof PortalSessionEnded || !active) return
        setFailedFor(companyId)
      }
    })()
    return () => { active = false }
  }, [portalFetch, company.id])

  const rows = loaded && loaded.companyId === company.id ? loaded.rows : null
  let body
  if (failedFor === company.id) {
    body = <PortalNotice>Could not load calibrations. Please refresh.</PortalNotice>
  } else if (!rows) {
    body = <div className="text-sm text-black/40">Loading...</div>
  } else {
    body = (
      <section className={PORTAL_TABLE_BOX}>
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>{['Date', 'Calibration', 'Place', 'Lots', 'Cuppers', 'Report'].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.length === 0
              ? <tr><td colSpan={6} className="py-10 text-center text-[13px] text-black/40">No calibrations yet.</td></tr>
              : rows.map((r) => <Row key={`${company.id}:${r.id}`} row={r} companyId={company.id} />)}
          </tbody>
        </table>
      </section>
    )
  }
  return (
    <div>
      <h1 className="text-xl font-semibold">Calibrations</h1>
      <div className="mt-[18px]">{body}</div>
    </div>
  )
}
