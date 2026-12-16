import { notFound } from 'next/navigation'
import { GuestApp } from '@/components/calibration/guest/guest-app'
import { normalizeCode } from '@/lib/calibration/tokens'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ s?: string | string[] }> }

/** A phone at the table. `?s=` is the sample number printed on the card that was scanned. */
export default async function CalibratePage({ params, searchParams }: Props) {
  const { code: raw } = await params
  const code = normalizeCode(raw)
  if (!code) notFound()
  const s = (await searchParams).s
  const position = Number(Array.isArray(s) ? s[0] : s)
  return <GuestApp code={code} initialPosition={Number.isInteger(position) && position > 0 ? position : null} />
}
