/**
 * Daniel's one-off reset of the Santos "Certificates to send" queue, 24 December
 * 2026: certificates issued before this moment no longer count as waiting and
 * "Send unsent" leaves them out. Nothing is recorded as sent, so the Sent column
 * stays true, and a certificate ticked by hand still goes out. Other
 * laboratories keep their own queue.
 */
export const SEND_QUEUE_RESET_AT = '2026-12-24T12:03:00Z'
