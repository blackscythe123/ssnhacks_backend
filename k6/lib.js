import http from 'k6/http'
import { check, fail } from 'k6'
import { SharedArray } from 'k6/data'
import { Counter } from 'k6/metrics'

export const API = __ENV.API_URL || 'http://localhost:3002'
export const TEAMS = Number(__ENV.TEAMS || 300)
export const REVIEWERS = Number(__ENV.REVIEWERS || 12)
export const SELECT = Number(__ENV.SELECT || 30)
export const unexpected = new Counter('unexpected_responses')
const dropped = new Counter('dropped_connections')

// Against the deployed system every person has a real sign-in token (see live.mjs). Locally a test header does the job.
const LIVE = __ENV.USERS_FILE ? new SharedArray('people', () => JSON.parse(open(__ENV.USERS_FILE))) : null
const at = {}
if (LIVE) for (let i = 0; i < LIVE.length; i++) { const p = LIVE[i]; at[p.label] = i; at[p.sub] = i }
export const subOf = (label) => (LIVE ? LIVE[at[label]].sub : label)
export const PS_PREFIX = __ENV.PS_PREFIX || ''

export const who = (sub, roles = 'participant') => LIVE ? { authorization: `Bearer ${LIVE[at[sub]].token}`, 'content-type': 'application/json' } : ({ 'x-dev-user': `${sub}|${sub}@load.test|${roles}`, 'content-type': 'application/json' })
export const ADMIN = who('load-admin', 'admin')
export const VOL = (i) => who(`load-vol-${i}`, 'volunteer')
export const teamSub = (i) => `load-team-${String(i).padStart(3, '0')}`

const ID = /load-[a-z]+-\d+|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g
/** Calls the API and records anything outside `ok` statuses as an error. */
export function req(method, path, body, headers, ok = [200, 201]) {
  const res = http.request(method, `${API}${path}`, body === undefined ? null : JSON.stringify(body), {
    headers, tags: { name: `${method} ${path.replace(ID, ':id').replace(/\?.*/, '')}` },
    responseCallback: http.expectedStatuses(...ok),
  })
  const good = check(res, { [`${method} ${path.split('?')[0].replace(ID, ':id')} -> ${ok.join('/')}`]: (r) => ok.includes(r.status) })
  if (!good) {
    unexpected.add(1)
    console.error(`${method} ${path} -> ${res.status} ${String(res.body).slice(0, 200)}`)
  }
  return res
}
export const json = (res) => { try { return res.json() } catch { return null } }

const put = (url, bytes) => http.put(url, bytes, { headers: { 'content-type': 'application/pdf' }, tags: { name: 'PUT file' }, responseCallback: http.expectedStatuses(200) })
export function putFile(url, bytes) {
  let res = put(url, bytes)
  // Status 0: the connection dropped on this computer's side and never got an answer. Counted apart, then tried again.
  for (let i = 0; i < 3 && res.status === 0; i++) { dropped.add(1); res = put(url, bytes) }
  if (!check(res, { 'file upload -> 200': (r) => r.status === 200 })) { unexpected.add(1); console.error(`upload -> ${res.status}`) }
}

/** Smallest valid one-page PDF whose text layer contains `text` (ASCII only). */
export function makePdf(text) {
  const esc = text.replace(/[()\\]/g, (m) => `\\${m}`)
  const stream = `BT /F1 12 Tf 40 700 Td (${esc}) Tj ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = []
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return out
}

export function expectEq(label, got, want) {
  if (!check(null, { [label]: () => got === want })) { unexpected.add(1); console.error(`${label}: got ${got}, want ${want}`) }
}

export const thresholds = {
  unexpected_responses: ['count==0'],
  checks: ['rate==1.0'],
  'http_req_duration{expected_response:true}': ['p(95)<1500'],
}
export { fail }
