import { Resend } from 'resend'
import { escapeHtml } from '@/lib/html'
import { LOCALE_TAGS, t, type Locale } from './i18n'
import { CALIBRATION_FROM, CALIBRATION_REPLY_TO } from './mail-from'

/**
 * The calibration report, emailed to a guest who asked for it. The address
 * is used for this one email; nothing about it is stored.
 */
export async function sendReportEmail(args: {
  to: string
  locale: Locale
  session: { title: string; session_date: string; location: string | null }
  pdf: { buffer: Buffer; name: { ascii: string } }
}): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY) return { ok: false, error: 'Email is not configured' }
  const { to, locale, session, pdf } = args
  const date = new Date(`${session.session_date}T12:00:00`).toLocaleDateString(LOCALE_TAGS[locale], { day: 'numeric', month: 'long', year: 'numeric' })
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #151618;">
      <p style="color:#556b2f; font-size:12px; letter-spacing:0.08em; text-transform:uppercase; margin:0 0 8px;">${escapeHtml(t(locale, 'brand'))} · ${escapeHtml(t(locale, 'calibration'))}</p>
      <h2 style="margin:0 0 4px; font-size:20px;">${escapeHtml(session.title)}</h2>
      <p style="margin:0 0 16px; font-size:13px; color:#777;">${escapeHtml([date, session.location].filter(Boolean).join(' · '))}</p>
      <p style="font-size:14px; line-height:1.5;">${escapeHtml(t(locale, 'report_attached'))}</p>
    </div>`
  try {
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: CALIBRATION_FROM,
      replyTo: CALIBRATION_REPLY_TO,
      to: [to],
      subject: `${t(locale, 'report_title')}: ${session.title}`,
      html,
      attachments: [{ filename: pdf.name.ascii, content: pdf.buffer }],
    })
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'send failed' }
  }
}
