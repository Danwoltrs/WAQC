import { isValidEmail } from '@/lib/html'
import { COMPANY_ROLES, NAME_MAX, type CompanyRole } from './types'
import { COMPANY_NAME_MAX } from './table-companies'

/**
 * "Register your company": a guest leaves their company's details; Wolthers
 * staff link the request to a client in the register (adding the client
 * first when it is new) and can then open the portal for the contact.
 */

export const REQUEST_STATUSES = ['pending', 'linked', 'declined'] as const
export type RequestStatus = (typeof REQUEST_STATUSES)[number]

export interface CompanyRequestInput {
  company_name: string
  country: string | null
  role: CompanyRole
  contact_name: string
  email: string
  phone: string | null
}

export interface CompanyRequest extends CompanyRequestInput {
  id: string
  participant_id: string | null
  status: RequestStatus
  company_id: string | null
  /** The register's name for the linked client. */
  linked_name: string | null
  created_at: string
}

export const REQUEST_COLUMNS =
  'id, participant_id, company_name, country, role, contact_name, email, phone, status, company_id, created_at, companies(name, fantasy_name)'

/** Requests a session takes, and a seat may send, before the form says no. */
export const REQUESTS_PER_SESSION = 100
export const REQUESTS_PER_SEAT = 3

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

export function cleanCompanyRequest(raw: unknown): { ok: true; value: CompanyRequestInput } | { ok: false; error: string } {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const company = text(r.company_name, COMPANY_NAME_MAX)
  if (!company) return { ok: false, error: 'company_required' }
  const contact = text(r.contact_name, NAME_MAX)
  if (!contact) return { ok: false, error: 'name_required' }
  const email = typeof r.email === 'string' ? r.email.trim().toLowerCase() : ''
  if (!isValidEmail(email)) return { ok: false, error: 'invalid_email' }
  const role = (COMPANY_ROLES as readonly string[]).includes(String(r.role)) ? (r.role as CompanyRole) : 'other'
  return {
    ok: true,
    value: { company_name: company, country: text(r.country, 60), role, contact_name: contact, email, phone: text(r.phone, 40) },
  }
}

export function toCompanyRequest(row: any): CompanyRequest {
  const c = row.companies
  return {
    id: row.id,
    participant_id: row.participant_id ?? null,
    company_name: row.company_name,
    country: row.country ?? null,
    role: row.role,
    contact_name: row.contact_name,
    email: row.email,
    phone: row.phone ?? null,
    status: row.status,
    company_id: row.company_id ?? null,
    linked_name: (c?.fantasy_name || c?.name || null) as string | null,
    created_at: row.created_at,
  }
}
