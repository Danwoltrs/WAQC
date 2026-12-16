import { VerifyAccount } from '@/components/calibration/guest/verify-account'

/** Lands from the emailed link: the token is in the #fragment, so it never reaches a server log. */
export default function VerifyPage() {
  return <VerifyAccount />
}
