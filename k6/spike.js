// The worst second of the event: every team opens or refreshes the dashboard at the same moment, five times.
import { sleep } from 'k6'
import { TEAMS, req, teamSub, thresholds, who } from './lib.js'

export const options = { scenarios: { everyone: { executor: 'per-vu-iterations', vus: TEAMS, iterations: 1, maxDuration: '1m' } }, thresholds }

export function setup() { return { start: Date.now() + 5000 } }
export default function (data) {
  const h = who(teamSub(__VU - 1))
  for (let wave = 0; wave < 5; wave++) {
    const at = data.start + wave * 4000 + Math.random() * 1000
    if (Date.now() < at) sleep((at - Date.now()) / 1000)
    req('GET', '/me', undefined, h)
    req('GET', '/problem-statements', undefined, h)
  }
}
