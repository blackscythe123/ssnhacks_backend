// Phase 3: every selected team rushes for slots at the same instant (30 slots in total),
// pays, gets verified by volunteers in parallel, then checks in (twice, to prove it is idempotent).
import { sleep } from 'k6'
import exec from 'k6/execution'
import { ADMIN, PS_PREFIX, SELECT, VOL, expectEq, json, makePdf, putFile, req, thresholds, who } from './lib.js'

export const options = {
  scenarios: {
    rush: { executor: 'per-vu-iterations', vus: SELECT, iterations: 1, maxDuration: '5m', exec: 'rush' },
    outsiders: { executor: 'per-vu-iterations', vus: 10, iterations: 1, exec: 'outsider' },
    volunteers: { executor: 'per-vu-iterations', vus: 4, iterations: 1, maxDuration: '1m', exec: 'verify' },
    checkin: { executor: 'per-vu-iterations', vus: 6, iterations: 1, maxDuration: '1m', exec: 'checkin' },
  },
  thresholds,
}

// Zero-based position inside the running scenario (vu.idInTest counts across all scenarios).
const me = () => exec.scenario.iterationInTest
const GIVE_UP_MS = 45000

export function setup() {
  const teams = json(req('GET', '/admin/teams', undefined, ADMIN)) || []
  const selected = teams.filter((t) => t.round1Result === 'selected').map((t) => t.teamId)
  const others = teams.filter((t) => t.round1Result === 'not_selected').slice(0, 10).map((t) => t.teamId)
  expectEq('selected teams found', selected.length, SELECT)
  return { selected, others, start: Date.now() + 3000 }
}

export function rush(data) {
  const sub = data.selected[me()]
  const h = who(sub)
  while (Date.now() < data.start) sleep(0.05) // everyone fires together
  let hold = null
  for (let attempt = 0; attempt < 8 && !hold; attempt++) {
    const list = json(req('GET', '/round2/problem-statements', undefined, h)) || []
    if (!Array.isArray(list)) continue // already counted as unexpected
    const open = list.filter((p) => p.slotsLeft > 0)
    if (!open.length) break
    const pick = open[(me() + attempt) % open.length].psId
    const r = req('POST', '/round2/hold', { problemStatementId: pick }, h, [201, 409]) // 409 = lost the race, try another
    if (r.status === 201) hold = r.json()
  }
  expectEq(`team ${sub} got a slot`, !!hold, true)
  if (!hold) return
  const link = json(req('POST', '/round2/receipt-upload-url', undefined, h))
  const paymentId = `pay_LOAD${sub.slice(-3)}X${me()}`
  putFile(link.uploadUrl, makePdf(`Razorpay receipt Payment ID ${paymentId} Amount Paid Rs 500.00`))
  req('POST', '/round2/confirm', { holdId: hold.holdId, paymentId, receiptKey: link.key }, h)
}

export function outsider(data) {
  const sub = data.others[me()]
  if (!sub) return
  while (Date.now() < data.start) sleep(0.05)
  req('POST', '/round2/hold', { problemStatementId: `${PS_PREFIX}AI-01` }, who(sub), [403]) // not selected: must be refused
}

export function verify() {
  const h = VOL(me())
  const mine = me(), until = Date.now() + GIVE_UP_MS
  while (Date.now() < until) {
    const all = json(req('GET', '/verify/queue?status=all', undefined, h)) || []
    if (!Array.isArray(all)) { sleep(0.5); continue }
    if (all.filter((x) => x.state === 'confirmed').length >= SELECT) break
    const q = all.filter((x) => x.state === 'pending')
    // Each volunteer takes every 4th team so they don't collide (collisions return 409, also fine).
    for (const item of q.filter((_, i) => i % 4 === mine)) {
      const d = json(req('GET', `/verify/${item.teamId}`, undefined, h))
      expectEq(`receipt for ${item.teamId} has no flags`, d && Object.values(d.flags).some(Boolean), false)
      req('POST', `/verify/${item.teamId}/approve`, undefined, h, [200, 409])
    }
    sleep(0.5)
  }
}

export function checkin(data) {
  const mine = me(), h = VOL(10 + mine), until = Date.now() + GIVE_UP_MS
  for (const [i, sub] of data.selected.entries()) {
    if (i % 6 !== mine) continue
    // The ticket does not exist (404) until a volunteer approves the payment.
    let res = req('GET', '/me/ticket', undefined, who(sub), [200, 404])
    while (res.status === 404 && Date.now() < until) { sleep(0.5); res = req('GET', '/me/ticket', undefined, who(sub), [200, 404]) }
    expectEq(`ticket issued for ${sub}`, res.status, 200)
    if (res.status !== 200) continue
    const t = res.json()
    const first = json(req('POST', '/checkin', { qrToken: t.token }, h))
    expectEq(`first scan of ${sub} checks in`, first && first.already, false)
    const again = json(req('POST', '/checkin', { qrToken: t.token }, h))
    expectEq(`second scan of ${sub} says already`, again && again.already, true)
  }
}

export function teardown(data) {
  const teams = json(req('GET', '/admin/teams', undefined, ADMIN)) || []
  const ps = json(req('GET', '/problem-statements', undefined, ADMIN)) || []
  expectEq('confirmed teams', teams.filter((t) => t.round2 === 'confirmed').length, SELECT)
  expectEq('checked-in teams', teams.filter((t) => t.checkedInAt).length, SELECT)
  expectEq('slots taken add up', ps.reduce((a, p) => a + p.taken, 0), SELECT)
  expectEq('no problem statement oversold', ps.every((p) => p.taken <= p.capacity), true)
  const ids = teams.map((t) => t.paymentId).filter(Boolean)
  expectEq('payment IDs unique', new Set(ids).size, ids.length)
}
