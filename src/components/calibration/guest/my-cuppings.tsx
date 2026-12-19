'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { LOCALE_TAGS } from '@/lib/calibration/i18n'
import type { SessionStatus } from '@/lib/calibration/types'
import { quarter } from '@/lib/calibration/stats'
import { DownloadReportButton } from '../download-report'
import { CalibrationI18nProvider, makeI18n } from '../i18n-context'
import { AccountPanel } from './account-panel'
import { api, getToken } from './client'
import { Brand, LanguageSelect, useGuestLocale } from './shell'

interface HistoryItem {
  code: string
  title: string
  session_date: string
  location: string | null
  status: SessionStatus
  company_name: string | null
  samples: number
  complete: number
  my_average: number | null
}

/** A guest's own cuppings, once they have an account: each opens as theirs, and its report is a tap away once out. */
export function MyCuppings() {
  const [locale, setLocale] = useGuestLocale()
  const i = makeI18n(locale)
  const [data, setData] = useState<{ account: { email: string } | null; sessions: HistoryItem[] } | null>(null)
  const [error, setError] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await api('/api/calibrate/account'))
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  return (
    <CalibrationI18nProvider locale={locale}>
      <div className="min-h-dvh bg-background px-4 pb-10 pt-[max(12px,env(safe-area-inset-top))] text-foreground">
        <div className="mx-auto max-w-[560px]">
          <header className="flex items-center justify-between py-2">
            <Brand />
            <LanguageSelect value={locale} onChange={setLocale} />
          </header>
          <h1 className="mb-4 mt-4 text-[24px] font-semibold">{i.t('my_cuppings')}</h1>

          {!data ? (
            <p className="text-[14px] text-muted-foreground">{error ? i.t('error_generic') : i.t('loading')}</p>
          ) : !data.account ? (
            <section className="rounded-[20px] border-[0.5px] border-border bg-card p-5">
              <AccountPanel account={null} hideHistoryLink />
            </section>
          ) : (
            <div className="space-y-4">
              {data.sessions.length === 0 ? (
                <p className="text-[14px] text-muted-foreground">{i.t('no_cuppings')}</p>
              ) : (
                <ul className="space-y-2">
                  {data.sessions.map((s) => (
                    <li key={s.code} className="rounded-[16px] border-[0.5px] border-border bg-card">
                      <Link href={`/calibrate/${s.code}`} className="flex items-center gap-3 p-4">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[15px] font-semibold">{s.title}</p>
                          <p className="truncate text-[12px] text-muted-foreground">
                            {new Date(`${s.session_date}T12:00:00`).toLocaleDateString(LOCALE_TAGS[locale], { day: 'numeric', month: 'short', year: 'numeric' })}
                            {s.location && ` · ${s.location}`}
                            {s.company_name && ` · ${s.company_name}`}
                          </p>
                          <p className="mt-1 text-[12px] tabular-nums text-muted-foreground">
                            {i.t('progress', { done: s.complete, total: s.samples })}
                            {s.my_average !== null && <> · {i.t('your_average')}: <span className="font-semibold text-foreground">{i.num(quarter(s.my_average))}</span></>}
                          </p>
                        </div>
                        {(s.status === 'revealed' || s.status === 'closed') && (
                          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium">{i.t('tab_results')}</span>
                        )}
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </Link>
                      {(s.status === 'revealed' || s.status === 'closed') && (
                        <DownloadReportButton
                          className="-mt-1 px-4 pb-4"
                          url={`/api/calibrate/${s.code}/report?lang=${locale}`}
                          token={() => getToken(s.code)}
                          label={i.t('download_report')}
                          busyLabel={i.t('preparing_report')}
                          errorLabel={i.t('error_generic')}
                          fallbackName={`calibration-report-${locale}.pdf`}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <section className="rounded-[20px] border-[0.5px] border-border bg-card p-4">
                <AccountPanel account={data.account} hideHistoryLink onSignedOut={() => load()} />
              </section>
            </div>
          )}
        </div>
      </div>
    </CalibrationI18nProvider>
  )
}
