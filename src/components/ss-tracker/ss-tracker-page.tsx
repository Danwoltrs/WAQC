'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import type { SsColumnKey } from '@/lib/ss-tracker/columns'
import { rowsToCsv } from '@/lib/ss-tracker/csv'
import type { RequestKind, SsRow } from '@/lib/ss-tracker/types'
import {
  clientOptions, filterRows, nextSort, rowsInTab, sortRows, tabCounts, toggleAll, type SortState, type TrackerTab,
} from '@/lib/ss-tracker/view'
import { SsAskDialog } from './ss-ask-dialog'
import { SsDrawer } from './ss-drawer'
import { SsHoverCard, clampHoverLeft, estimateHoverHeight, hoverCardPlacement } from './ss-hover-card'
import { SsTable } from './ss-table'
import { SsToolbar } from './ss-toolbar'
import { useHoverCard } from './use-hover-card'
import { useReadableLabs } from './use-readable-labs'

/** GET /api/ss-tracker: the rows of one lab view, whether it is read-only, and Brazil's date. */
interface TrackerData { rows: SsRow[]; labId: string | null; readOnly: boolean; today: string }

// Until the header has been measured: the 52 px title row + the 52 px toolbar row.
const DEFAULT_HEADER_HEIGHT = 104

/** The lab view asked for in the address bar (`?lab=`); null for the user's own. */
function labFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get('lab')?.trim() || null
}

/** Puts the focus back on a row of the table (after its drawer closes), when it is still shown. */
function focusRow(rowKey: string) {
  const rows = document.querySelectorAll<HTMLElement>('tr[data-row-key]')
  Array.from(rows).find(el => el.dataset.rowKey === rowKey)?.focus()
}

function downloadCsv(csv: string, fileName: string) {
  // The byte-order mark makes Excel read the file as UTF-8 (Cooxupé, the · in a leg number).
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * /samples/ss-tracker: the PSS-approved contracts whose shipment samples are still owed, one line
 * per contract leg, in tabs by what to do next. The server decides every row's tab and state; this
 * page filters, sorts, selects and exports what it was sent.
 */
export function SsTrackerPage() {
  const { labs, readsAll, ownLabId } = useReadableLabs()
  // undefined until the address bar has been read, after mount.
  const [requestedLab, setRequestedLab] = useState<string | null | undefined>(undefined)
  const [data, setData] = useState<TrackerData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadSeq = useRef(0)

  const [tab, setTab] = useState<TrackerTab>('all')
  const [client, setClient] = useState('all')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortState | null>(null)
  // Row keys. Kept across tabs, filters and searches; cleared when the lab changes.
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  // The hover card shows 400 ms after the pointer rests on a row; the drawer opens on `openRowKey`.
  const { shown: hover, onHover, hide: hideHover } = useHoverCard()
  const [openRowKey, setOpenRowKey] = useState<string | null>(null)
  // The request the composer (SsAskDialog) is open for: from Ask selected, or from the drawer.
  const [askRequest, setAskRequest] = useState<{ kind: RequestKind; rowKeys: string[] } | null>(null)

  // The table's header row pins under the page header, at its measured height (the toolbar wraps
  // on a narrow window). State, not a ref: MainLayout mounts this page after auth resolves.
  const [headerEl, setHeaderEl] = useState<HTMLDivElement | null>(null)
  const [headerHeight, setHeaderHeight] = useState(DEFAULT_HEADER_HEIGHT)
  useEffect(() => {
    if (!headerEl) return
    const measure = () => setHeaderHeight(Math.floor(headerEl.getBoundingClientRect().height))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(headerEl)
    return () => observer.disconnect()
  }, [headerEl])

  useEffect(() => setRequestedLab(labFromUrl()), [])

  const load = useCallback(async (lab: string | null) => {
    const seq = ++loadSeq.current
    setError(null)
    try {
      const res = await fetch(`/api/ss-tracker${lab ? `?lab=${encodeURIComponent(lab)}` : ''}`)
      const body = await res.json().catch(() => null)
      if (seq !== loadSeq.current) return
      if (!res.ok || !Array.isArray(body?.rows)) throw new Error(body?.error || 'Could not load the SS tracker')
      const next = body as TrackerData
      setData(next)
      // A row that left the list (finished, or another lab's) is no longer selected, nor open.
      const keys = new Set(next.rows.map(r => r.rowKey))
      setSelected(prev => new Set([...prev].filter(k => keys.has(k))))
      setOpenRowKey(prev => (prev && keys.has(prev) ? prev : null))
    } catch (e) {
      if (seq !== loadSeq.current) return
      setError(e instanceof Error ? e.message : 'Could not load the SS tracker')
    }
  }, [])

  useEffect(() => {
    if (requestedLab !== undefined) void load(requestedLab)
  }, [requestedLab, load])

  /** Re-read the rows of the current lab view; the rows on screen stay until they arrive. */
  const reload = useCallback(() => load(requestedLab ?? null), [load, requestedLab])

  const changeLab = useCallback((labId: string | null) => {
    const url = new URL(window.location.href)
    if (labId) url.searchParams.set('lab', labId)
    else url.searchParams.delete('lab')
    window.history.replaceState(null, '', url)
    // Another lab's rows: nothing of this one stays selected, open or shown while they load.
    setData(null)
    setSelected(new Set())
    setOpenRowKey(null)
    hideHover()
    setClient('all')
    setRequestedLab(labId)
  }, [hideHover])

  const rows = useMemo(() => data?.rows ?? [], [data])
  const clients = useMemo(() => clientOptions(rows), [rows])
  // A client whose rows all left after a reload falls back to All.
  const clientValue = client === 'all' || clients.some(c => c.value === client) ? client : 'all'
  const filtered = useMemo(() => filterRows(rows, { client: clientValue, search }), [rows, clientValue, search])
  const counts = useMemo(() => tabCounts(filtered), [filtered])
  const visible = useMemo(() => sortRows(rowsInTab(filtered, tab), sort), [filtered, tab, sort])

  const readOnly = data?.readOnly ?? false
  const today = data?.today ?? ''

  const onToggle = useCallback((rowKey: string, checked: boolean) => {
    setSelected(prev => {
      const next = new Set(prev)
      if (checked) next.add(rowKey)
      else next.delete(rowKey)
      return next
    })
  }, [])
  const onToggleAll = useCallback((checked: boolean) => setSelected(prev => toggleAll(prev, visible, checked)), [visible])
  const onSort = useCallback((key: SsColumnKey) => setSort(prev => nextSort(prev, key)), [])

  // Opening or closing a row hides its card: with the pointer still on the row, the card waits for a new rest.
  const openRow = useCallback((rowKey: string) => {
    hideHover()
    setOpenRowKey(rowKey)
  }, [hideHover])
  const closeDrawer = useCallback(() => {
    hideHover()
    if (openRowKey) focusRow(openRowKey)
    setOpenRowKey(null)
  }, [hideHover, openRowKey])
  /** The row as the server reads it after a change made in the drawer; its tab may change with it. */
  const onRowChange = useCallback((row: SsRow) => {
    setData(prev => (prev ? { ...prev, rows: prev.rows.map(r => (r.rowKey === row.rowKey ? row : r)) } : prev))
  }, [])
  // Another lab's view sends nothing: its Ask buttons are off, and the composer never opens there.
  const onAsk = useCallback((kind: RequestKind, rowKeys: string[]) => {
    if (!readOnly) setAskRequest({ kind, rowKeys })
  }, [readOnly])
  // Closed without a send, the rows are read again all the same: the composer may have been told the
  // list changed (a row finished on sys since the page loaded), or a send may have failed on the way
  // back. Ticks of rows still listed stay.
  const closeAsk = useCallback(() => {
    setAskRequest(null)
    void reload()
  }, [reload])
  /** An email went out: the rows' counts and tabs changed, and nothing stays ticked. */
  const onAskSent = useCallback(() => {
    setAskRequest(null)
    setSelected(new Set())
    void reload()
  }, [reload])
  const onReload = useCallback(() => void reload(), [reload])
  const drawerRow = openRowKey ? rows.find(r => r.rowKey === openRowKey) ?? null : null

  // The card is for the row under the pointer, never for the row whose drawer is open.
  const hoverRow = hover && hover.rowKey !== openRowKey ? rows.find(r => r.rowKey === hover.rowKey) ?? null : null
  const hoverAnchor = useMemo(() => {
    if (!hover || !hoverRow) return null
    const place = hoverCardPlacement(hover.rect, window.innerHeight, estimateHoverHeight(hoverRow))
    // Line the card up with the Contract column's left edge.
    const contractHead = document.querySelector('[data-col="contract"]')
    const left = contractHead ? contractHead.getBoundingClientRect().left : hover.rect.left
    return { ...place, left: clampHoverLeft(left, window.innerWidth) }
  }, [hover, hoverRow])

  // On They send the date is confirmed and the shipper sends the SS: chase that. Everywhere else, the date.
  const askSelected = () => {
    if (selected.size > 0) onAsk(tab === 'send' ? 'send_ss' : 'stuffing', [...selected])
  }

  return (
    <>
      <PageHeader
        ref={setHeaderEl}
        crumbs={[{ label: 'Samples', href: '/samples/qc' }, { label: 'SS tracker' }]}
        count={data && !error ? visible.length : undefined}
        actions={
          <>
            <Button variant="outline" size="sm" disabled={!data} onClick={() => data && downloadCsv(rowsToCsv(visible, data.today), `ss-tracker-${data.today}.csv`)}>
              <Download aria-hidden />
              Export
            </Button>
            <Button size="sm" disabled={selected.size === 0 || readOnly} onClick={askSelected}>
              Ask selected ({selected.size})
            </Button>
          </>
        }
        toolbar={
          <SsToolbar
            tab={tab}
            onTabChange={setTab}
            counts={counts}
            client={clientValue}
            onClientChange={setClient}
            clients={clients}
            lab={data ? data.labId : (requestedLab ?? ownLabId)}
            onLabChange={changeLab}
            labs={readsAll ? labs : []}
            allLabsOption={ownLabId === null}
            search={search}
            onSearchChange={setSearch}
          />
        }
      />
      {error ? (
        <div role="alert" className="flex items-center gap-3 px-6 py-6 text-sm">
          <span className="text-red-600 dark:text-red-400">{error}</span>
          <Button variant="outline" size="sm" onClick={reload}>Retry</Button>
        </div>
      ) : (
        <SsTable
          rows={visible}
          today={today}
          selected={selected}
          onToggle={onToggle}
          onToggleAll={onToggleAll}
          onOpen={openRow}
          onHover={onHover}
          activeRowKey={openRowKey}
          sort={sort}
          onSort={onSort}
          readOnly={readOnly}
          loading={!data}
          stickyTop={headerHeight}
        />
      )}
      {hoverRow && hoverAnchor && <SsHoverCard row={hoverRow} anchor={hoverAnchor} today={today} />}
      {data && drawerRow && (
        <SsDrawer
          key={drawerRow.rowKey}
          row={drawerRow}
          labId={data.labId}
          today={data.today}
          readOnly={data.readOnly}
          top={headerHeight}
          onClose={closeDrawer}
          onRowChange={onRowChange}
          onReload={onReload}
          onAsk={onAsk}
          onOpenRow={openRow}
        />
      )}
      {data && !data.readOnly && askRequest && (
        <SsAskDialog
          open
          kind={askRequest.kind}
          rowKeys={askRequest.rowKeys}
          rows={data.rows}
          lab={data.labId}
          onClose={closeAsk}
          onSent={onAskSent}
        />
      )}
    </>
  )
}
