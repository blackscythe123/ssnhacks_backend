import { API_URL } from './env'
import { clearUnsaved } from './router'
import { errorType, refresh, type Tokens } from './cognito'

export type Role = 'participant' | 'reviewer' | 'volunteer' | 'admin'
export type Session =
  | { mode: 'dev'; sub: string; email: string; roles: Role[] }
  | { mode: 'cognito'; email: string; tokens: Tokens }

const KEY = 'ssnhacks.session'
export const loadSession = (): Session | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null }
}
export const saveSession = (s: Session | null) => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY))

/** The login is no longer valid: forget it and show the sign-in page. */
function endSession() {
  saveSession(null)
  window.dispatchEvent(new Event('ssnhacks:signed-out'))
  clearUnsaved()
  location.hash = '#/login'
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

async function authHeaders(): Promise<Record<string, string>> {
  let s = loadSession()
  if (!s) return {}
  if (s.mode === 'dev') return { 'x-dev-user': `${s.sub}|${s.email}|${s.roles.join(',')}` }
  if (s.tokens.expiresAt - Date.now() < 60_000) {
    try { s = { ...s, tokens: await refresh(s.tokens) } } catch (e) {
      // Expired or revoked. A dropped connection has no type and keeps the login.
      if (errorType(e) !== 'NotAuthorizedException' && errorType(e) !== 'UserNotFoundException') throw e
      endSession()
      throw new ApiError(401, 'Your login expired. Sign in again.')
    }
    saveSession(s)
  }
  return { authorization: `Bearer ${s.tokens.idToken}` }
}

/** A dropped connection gives "Failed to fetch"; say what to do instead. */
async function send(url: string, init: RequestInit) {
  try { return await fetch(url, init) } catch { throw new ApiError(0, 'Could not reach the server. Check your internet connection and try again.') }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(`${API_URL}${path}`, {
    method,
    headers: { ...(await authHeaders()), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401) {
    endSession()
  }
  const type = res.headers.get('content-type') ?? ''
  const data = type.includes('json') ? await res.json() : await res.text()
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string })?.error ?? `Request failed (${res.status})`)
  return data as T
}

/** Ask the API for an upload link, then send the PDF straight to storage. Returns the file key. */
export async function uploadPdf(linkPath: string, file: File): Promise<string> {
  if (file.type && file.type !== 'application/pdf') throw new ApiError(422, 'Choose a PDF file')
  if (file.size > 10 * 1024 * 1024) throw new ApiError(422, 'The file must be 10 MB or less')
  const link = await api<{ key: string; uploadUrl: string }>('POST', linkPath)
  const res = await send(link.uploadUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: file })
  if (!res.ok) throw new ApiError(res.status, 'Upload failed. Try again')
  return link.key
}

/** Fetch the team list as a spreadsheet file and save it. */
export async function downloadTeamsCsv() {
  const csv = await api<string>('GET', '/admin/teams?format=csv')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  Object.assign(document.createElement('a'), { href: url, download: 'ssnhacks-teams.csv' }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---- shapes returned by the API ----
export interface Member { name: string; email: string; phone: string; college: string; year: string }
export interface Team { teamId: string; name: string; leaderEmail: string; members: Member[]; round1Result: 'pending' | 'selected' | 'not_selected'; round2: 'none' | 'held' | 'pending_verification' | 'receipt_needed' | 'confirmed' | 'rejected' | 'released'; round2Ps?: string; rejectionReason?: string; checkedInAt?: string }
export interface Submission { problemStatementId: string; videoUrl: string; repoUrl: string; pptKey: string; deployedUrl?: string; updatedAt: string; pptUrl?: string }
export interface ProblemStatement { psId: string; title: string; domain: string; brief: string; capacity: number; taken: number; slotsLeft?: number }
export interface Me {
  /** Server time when this was sent. */
  now?: number
  /** How far this device's clock is behind the server, in ms. Worked out on arrival. */
  skew?: number
  user: { sub: string; email: string; roles: Role[] }
  team: Team | null
  submission: Submission | null
  hold: { holdId: string; psId: string; state: 'held' | 'pending' | 'receipt_needed' | 'confirmed'; expiresAt: number; closesAt: number; paymentId?: string; receiptRequest?: string } | null
  settings: { round1Open: boolean; round1Deadline: string | null; round2Open: boolean; holdMinutes: number; feeAmount: number | null; paymentLink: string; maxTeamSize: number }
}
