// Loads the real dashboard page and every file it needs, the way a browser does. Public pages only, no sign-in.
import http from 'k6/http'
import { check } from 'k6'

const SITE = __ENV.SITE || 'https://hacks-dashboard.ssncc.in', VUS = Number(__ENV.VUS || 300)
export const options = {
  scenarios: { visitors: { executor: 'per-vu-iterations', vus: VUS, iterations: 3, maxDuration: '1m' } },
  thresholds: { checks: ['rate==1.0'], http_req_duration: ['p(95)<2000'] },
}
export default function () {
  const zip = { headers: { 'Accept-Encoding': 'gzip, br' } } // as browsers do
  const page = http.get(`${SITE}/`, zip)
  if (!check(page, { 'page loads': (r) => r.status === 200 })) return
  const files = [...page.body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => SITE + m[1])
  check(files, { 'page lists its files': (f) => f.length > 1 })
  for (const r of http.batch(files.map((f) => ['GET', f, null, zip]))) check(r, { 'file loads': (x) => x.status === 200 })
}
