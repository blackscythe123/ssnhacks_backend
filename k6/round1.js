// Phase 1: admin sets up, then 300 teams register and submit at the same time.
import exec from 'k6/execution'
import { ADMIN, PS_PREFIX, SELECT, TEAMS, json, makePdf, putFile, req, teamSub, thresholds, who } from './lib.js'

export const options = {
  scenarios: { teams: { executor: 'shared-iterations', vus: 60, iterations: TEAMS, maxDuration: '5m' } },
  thresholds,
}

const BIG_DECKS = Number(__ENV.BIG_DECKS || 0) // the first few teams upload an 8 MB deck
const PS = ['IOT', 'AI', 'WEB', 'FIN', 'HEALTH', 'EDU']
export function setup() {
  req('PUT', '/admin/settings', { round1Open: true, round1Deadline: null, round2Open: false, feeAmount: 500, paymentLink: 'https://rzp.io/l/load', holdMinutes: 10, reviewersPerTeam: 2 }, ADMIN)
  for (const id of PS) req('PUT', '/admin/problem-statements', { psId: `${PS_PREFIX}${id}-01`, title: `${id} challenge`, domain: id, brief: 'load test', capacity: SELECT / PS.length }, ADMIN)
  return { ps: PS.map((p) => `${PS_PREFIX}${p}-01`) }
}

export default function (data) {
  const i = exec.scenario.iterationInTest // unique 0..TEAMS-1 across all VUs (__ITER is per VU)
  const sub = teamSub(i)
  const h = who(sub)
  req('GET', '/me', undefined, h)
  req('GET', '/problem-statements', undefined, h)
  req('POST', '/teams', {
    name: `Load Team ${i}`,
    members: [1, 2, 3].map((m) => ({ name: `Member ${m} of ${i}`, email: `m${m}.${i}@load.test`, phone: '98765432' + String(10 + m), college: 'SSN', year: '3' })),
  }, h, [201])
  const link = json(req('POST', '/submissions/ppt-upload-url', undefined, h))
  if (!link) return
  putFile(link.uploadUrl, makePdf(`Deck of load team ${i}`) + (i < BIG_DECKS ? '%'.repeat(8 * 1024 * 1024) : ''))
  req('PUT', '/submissions/me', {
    problemStatementId: data.ps[i % data.ps.length], videoUrl: `https://youtu.be/load${i}`,
    repoUrl: `https://github.com/load/team-${i}`, pptKey: link.key, deployedUrl: i % 2 ? `https://team${i}.vercel.app` : '',
  }, h)
  req('GET', '/submissions/me', undefined, h)
}
