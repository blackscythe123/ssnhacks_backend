// Phase 2: reviewers sign in, admin assigns, all reviewers score in parallel, admin selects the top 30.
import { ADMIN, REVIEWERS, SELECT, TEAMS, expectEq, json, req, subOf, thresholds, who } from './lib.js'

export const options = {
  scenarios: { reviewers: { executor: 'per-vu-iterations', vus: REVIEWERS, iterations: 1, maxDuration: '5m' } },
  thresholds,
}
const rev = (i) => who(`load-rev-${i}`, 'reviewer')

export function setup() {
  for (let i = 0; i < REVIEWERS; i++) req('GET', '/me', undefined, rev(i))
  const a = json(req('POST', '/admin/review/assign', { reviewers: Array.from({ length: REVIEWERS }, (_, i) => subOf(`load-rev-${i}`)) }, ADMIN))
  expectEq('every submission assigned', a && a.assignedTeams, TEAMS)
}

export default function () {
  const h = rev(__VU - 1)
  const list = json(req('GET', '/review/assignments', undefined, h)) || []
  for (const item of list) {
    const d = json(req('GET', `/review/submissions/${item.teamId}`, undefined, h))
    if (!d) continue
    // A stable "quality" per team so rankings are meaningful, plus a per-reviewer bias.
    const q = parseInt(item.teamId.slice(-3), 16) % 10, bias = (__VU % 3) - 1
    const scores = Object.fromEntries(d.criteria.map((c) => [c.id, Math.max(0, Math.min(c.max, q + bias))]))
    req('PUT', `/review/submissions/${item.teamId}/score`, { scores, comment: 'load' }, h)
  }
}

export function teardown() {
  const results = json(req('GET', '/admin/results', undefined, ADMIN)) || []
  expectEq('every team ranked', results.length, TEAMS)
  expectEq('every team has 2 reviews', results.every((r) => r.reviews === 2), true)
  const sel = json(req('POST', '/admin/results/select', { count: SELECT, notify: true }, ADMIN))
  expectEq('selected count', sel && sel.selected, SELECT)
  req('PUT', '/admin/settings', { round2Open: true }, ADMIN)
}
