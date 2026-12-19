/**
 * Who calibration emails come from. Resend sends only from a verified domain:
 * qc.wolthers.com is (the staff invites send from it), wolthers.com is not,
 * so replies go to the QC inbox instead.
 */
export const CALIBRATION_FROM = 'Wolthers QC <noreply@qc.wolthers.com>'
export const CALIBRATION_REPLY_TO = 'qualitycontrol@wolthers.com'
