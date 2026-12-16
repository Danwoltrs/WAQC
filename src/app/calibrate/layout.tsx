import type { Metadata } from 'next'

/**
 * Guest calibration pages: public, phone-first, no app chrome. The session
 * code in the link is the invitation, so keep these out of search engines.
 */
export const metadata: Metadata = {
  title: 'Calibration cupping · Wolthers & Associates',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default function CalibrateLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
