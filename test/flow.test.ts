import { rm } from 'node:fs/promises'
import { afterAll, describe, expect, it } from 'vitest'
import { DeleteTableCommand } from '@aws-sdk/client-dynamodb'
import { config } from '../src/config.js'
import { ddb, key } from '../src/lib/db.js'
import { localOutbox } from '../src/lib/email.js'
import { get, put, type Hold, type Team } from '../src/lib/model.js'
import { placeHold, releaseExpiredHolds } from '../src/lib/round2.js'
import { signToken } from '../src/lib/sign.js'
import { as, call, makePdf, member, upload } from './helpers.js'

// Full event flow against DynamoDB Local (docker compose up -d dynamodb).
const ADMIN = as('admin1', 'admin')
const R1 = as('rev1', 'reviewer'), R2 = as('rev2', 'reviewer'), R3 = as('rev3', 'reviewer')
const VOL = as('vol1', 'volunteer')
const teams = ['alpha', 'bravo', 'charlie'] as const
const P = Object.fromEntries(teams.map((t) => [t, as(t)])) as unknown as Record<(typeof teams)[number], Record<string, string>>

afterAll(async () => {
  await ddb.send(new DeleteTableCommand({ TableName: config.tableName })).catch(() => {})
  await rm('.local-files-test', { recursive: true, force: true })
})

async function submitPpt(who: Record<string, string>, bytes = makePdf('Our deck')) {
  const u = await call(who, 'POST', '/submissions/ppt-upload-url')
  expect(u.status).toBe(200)
  expect((await upload(u.json.uploadUrl, bytes)).status).toBe(200)
  return u.json.key as string
}

describe('round 1', () => {
  it('admin_sets_up_problem_statements_and_settings', async () => {
    expect((await call(ADMIN, 'PUT', '/admin/problem-statements', { psId: 'PS-1', title: 'Smart campus', domain: 'IoT', brief: 'x', capacity: 1 })).status).toBe(200)
    expect((await call(ADMIN, 'PUT', '/admin/problem-statements', { psId: 'PS-2', title: 'Health', domain: 'AI', capacity: 5 })).status).toBe(200)
    const s = await call(ADMIN, 'PUT', '/admin/settings', { feeAmount: 500, paymentLink: 'https://rzp.io/l/ssnhacks', holdMinutes: 10 })
    expect(s.json.feeAmount).toBe(500)
    expect((await call(P.alpha, 'GET', '/problem-statements')).json.map((p: { psId: string }) => p.psId)).toEqual(['PS-2', 'PS-1'])
  })

  it('participants_cannot_use_admin_routes', async () => {
    expect((await call(P.alpha, 'PUT', '/admin/settings', { round2Open: true })).status).toBe(403)
  })

  it('team_registration_validates_and_allows_one_team_per_account', async () => {
    const bad = await call(P.alpha, 'POST', '/teams', { name: 'A', members: [{ ...member('a1'), phone: '12' }] })
    expect(bad.status).toBe(422)
    expect(bad.json.error).toMatch(/phone/)
    for (const t of teams) expect((await call(P[t], 'POST', '/teams', { name: `Team ${t}`, members: [member(`${t}1`), member(`${t}2`)] })).status).toBe(201)
    expect((await call(P.alpha, 'POST', '/teams', { name: 'Again', members: [member('x')] })).status).toBe(409)
    const tooBig = await call(P.alpha, 'PATCH', '/teams/me', { name: 'A', members: ['1', '2', '3', '4', '5'].map(member) })
    expect(tooBig.status).toBe(422)
  })

  it('submission_requires_video_repo_and_a_real_pdf', async () => {
    const pptKey = await submitPpt(P.alpha)
    const base = { problemStatementId: 'PS-1', videoUrl: 'https://youtu.be/abc123', repoUrl: 'https://github.com/team/alpha', pptKey }
    expect((await call(P.alpha, 'PUT', '/submissions/me', { ...base, videoUrl: 'https://vimeo.com/1' })).json.error).toMatch(/YouTube or Google Drive/)
    expect((await call(P.alpha, 'PUT', '/submissions/me', { ...base, repoUrl: 'https://gitlab.com/a/b' })).json.error).toMatch(/github/)
    const fakeKey = await submitPpt(P.alpha, new TextEncoder().encode('PNG pretending to be pdf'))
    expect((await call(P.alpha, 'PUT', '/submissions/me', { ...base, pptKey: fakeKey })).json.error).toMatch(/must be a PDF/)
    expect((await call(P.alpha, 'PUT', '/submissions/me', { ...base, pptKey: base.pptKey.replace('alpha', 'bravo') })).status).toBe(403)
    const ok = await call(P.alpha, 'PUT', '/submissions/me', { ...base, deployedUrl: 'https://alpha.vercel.app' })
    expect(ok.status).toBe(200)
    const mine = await call(P.alpha, 'GET', '/submissions/me')
    expect(mine.json.pptUrl).toContain('/local-files?t=')
    for (const t of ['bravo', 'charlie'] as const) {
      const k = await submitPpt(P[t])
      expect((await call(P[t], 'PUT', '/submissions/me', { ...base, repoUrl: `https://github.com/team/${t}`, pptKey: k, problemStatementId: 'PS-2' })).status).toBe(200)
    }
  })

  it('submissions_close_after_the_deadline', async () => {
    await call(ADMIN, 'PUT', '/admin/settings', { round1Deadline: '2020-01-01T00:00:00Z' })
    expect((await call(P.alpha, 'POST', '/submissions/ppt-upload-url')).status).toBe(410)
    expect((await call(P.alpha, 'GET', '/me')).json.settings.round1Open).toBe(false)
    await call(ADMIN, 'PUT', '/admin/settings', { round1Deadline: null })
  })

  it('reviewers_score_only_their_assigned_submissions', async () => {
    for (const r of [R1, R2, R3]) await call(r, 'GET', '/me') // reviewers appear after first sign-in
    const a = await call(ADMIN, 'POST', '/admin/review/assign', {})
    expect(a.json).toEqual({ assignedTeams: 3, reviewers: 3, perTeam: 2 })
    const scoreSheet: Record<string, Record<string, number>> = { alpha: { idea: 9, build: 9, tech: 8, pitch: 9 }, bravo: { idea: 5, build: 4, tech: 5, pitch: 6 }, charlie: { idea: 7, build: 7, tech: 6, pitch: 7 } }
    let scored = 0
    for (const r of [R1, R2, R3]) {
      const list = (await call(r, 'GET', '/review/assignments')).json as { teamId: string }[]
      for (const item of list) {
        const detail = await call(r, 'GET', `/review/submissions/${item.teamId}`)
        expect(detail.json.criteria).toHaveLength(4)
        expect((await call(r, 'PUT', `/review/submissions/${item.teamId}/score`, { scores: { ...scoreSheet[item.teamId], idea: 11 } })).status).toBe(422)
        expect((await call(r, 'PUT', `/review/submissions/${item.teamId}/score`, { scores: scoreSheet[item.teamId], comment: 'ok' })).status).toBe(200)
        scored++
      }
    }
    expect(scored).toBe(6)
    const allAssigned = new Set(((await call(R1, 'GET', '/review/assignments')).json as { teamId: string }[]).map((x) => x.teamId))
    const notMine = teams.find((t) => !allAssigned.has(t))!
    expect((await call(R1, 'GET', `/review/submissions/${notMine}`)).status).toBe(403)
  })

  it('results_rank_by_normalised_score_and_select_the_top_teams', async () => {
    const r = await call(ADMIN, 'GET', '/admin/results')
    expect(r.json.map((x: { teamId: string }) => x.teamId)).toEqual(['alpha', 'charlie', 'bravo'])
    const sel = await call(ADMIN, 'POST', '/admin/results/select', { count: 2, notify: true })
    expect(sel.json).toEqual({ selected: 2, notSelected: 1 })
    expect(localOutbox.filter((e) => e.subject.includes('round 2'))).toHaveLength(2)
    expect((await get<Team>(key.team('bravo')))?.round1Result).toBe('not_selected')
  })
})

describe('round 2', () => {
  it('slot_booking_waits_for_admin_to_open_it', async () => {
    expect((await call(P.alpha, 'POST', '/round2/hold', { problemStatementId: 'PS-1' })).status).toBe(410)
    await call(ADMIN, 'PUT', '/admin/settings', { round2Open: true })
  })

  it('scores_freeze_once_round_2_opens', async () => {
    const list = (await call(R1, 'GET', '/review/assignments')).json as { teamId: string }[]
    expect((await call(R1, 'PUT', `/review/submissions/${list[0]!.teamId}/score`, { scores: { idea: 1, build: 1, tech: 1, pitch: 1 } })).status).toBe(410)
  })

  it('teams_not_selected_cannot_book', async () => {
    expect((await call(P.bravo, 'POST', '/round2/hold', { problemStatementId: 'PS-2' })).status).toBe(403)
  })

  it('a_full_problem_statement_cannot_be_oversold', async () => {
    const h = await call(P.alpha, 'POST', '/round2/hold', { problemStatementId: 'PS-1' })
    expect(h.status).toBe(201)
    expect(h.json.paymentLink).toBe('https://rzp.io/l/ssnhacks')
    expect((await call(P.charlie, 'POST', '/round2/hold', { problemStatementId: 'PS-1' })).json.error).toMatch(/No slots left/)
    expect((await call(P.alpha, 'POST', '/round2/hold', { problemStatementId: 'PS-2' })).json.error).toMatch(/already hold/)
  })

  it('many_teams_racing_for_the_last_slot_get_exactly_one_winner', async () => {
    await call(ADMIN, 'PUT', '/admin/problem-statements', { psId: 'PS-RACE', title: 'Race', domain: 'Test', capacity: 1 })
    const racers = Array.from({ length: 12 }, (_, i) => `racer${i}`)
    for (const r of racers) await put(key.team(r), 'team', { teamId: r, name: r, leaderEmail: `${r}@t.dev`, members: [], round1Result: 'selected', round2: 'none', createdAt: '' })
    const results = await Promise.allSettled(racers.map((r) => placeHold(r, 'PS-RACE', 10)))
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await get<{ taken: number }>(key.ps('PS-RACE')))?.taken).toBe(1)
  })

  it('an_expired_hold_releases_its_slot', async () => {
    const hold = await call(P.charlie, 'POST', '/round2/hold', { problemStatementId: 'PS-2' })
    expect(hold.status).toBe(201)
    const before = (await get<{ taken: number }>(key.ps('PS-2')))!.taken
    expect(await releaseExpiredHolds(Date.now() + 16 * 60_000)).toBeGreaterThanOrEqual(1)
    expect((await get<{ taken: number }>(key.ps('PS-2')))!.taken).toBe(before - 1)
    expect((await get<Team>(key.team('charlie')))?.round2).toBe('released')
    // Every hold older than the window goes: alpha's and the racer's too.
    expect((await get<Team>(key.team('alpha')))?.round2).toBe('released')
    expect((await get<{ taken: number }>(key.ps('PS-RACE')))?.taken).toBe(0)
  })

  it('a_team_can_give_up_its_hold', async () => {
    expect((await call(P.charlie, 'POST', '/round2/hold', { problemStatementId: 'PS-2' })).status).toBe(201)
    expect((await call(P.charlie, 'DELETE', '/round2/hold')).status).toBe(200)
    expect((await get<Team>(key.team('charlie')))?.round2).toBe('released')
  })

  async function uploadReceipt(who: Record<string, string>, bytes: Uint8Array) {
    const u = await call(who, 'POST', '/round2/receipt-upload-url')
    expect(u.status).toBe(200)
    await upload(u.json.uploadUrl, bytes)
    return u.json.key as string
  }

  it('confirming_payment_flags_receipts_and_blocks_reused_payment_ids', async () => {
    const fresh = await call(P.alpha, 'POST', '/round2/hold', { problemStatementId: 'PS-1' })
    expect(fresh.status).toBe(201)
    const holdId = fresh.json.holdId
    const shot = await uploadReceipt(P.alpha, makePdf(' '))
    const ok = await call(P.alpha, 'POST', '/round2/confirm', { holdId, paymentId: 'pay_ABC123XYZ', receiptKey: shot })
    expect(ok.status).toBe(200)
    const detail = await call(VOL, 'GET', '/verify/alpha')
    expect(detail.json.flags).toEqual({ noText: true, paymentIdNotFound: true, amountNotFound: true })

    // charlie tries to reuse alpha's payment ID
    const h = await call(P.charlie, 'POST', '/round2/hold', { problemStatementId: 'PS-2' })
    const k = await uploadReceipt(P.charlie, makePdf('Payment pay_ABC123XYZ Rs 500'))
    const dup = await call(P.charlie, 'POST', '/round2/confirm', { holdId: h.json.holdId, paymentId: 'PAY_abc123xyz', receiptKey: k })
    expect(dup.status).toBe(409)
    expect(dup.json.error).toMatch(/already been used/)
  })

  it('a_good_receipt_shows_no_flags', async () => {
    const holdId = (await call(P.charlie, 'GET', '/me')).json.hold.holdId
    const k = await uploadReceipt(P.charlie, makePdf('Razorpay receipt Payment ID pay_CHARLIE999 Amount Rs 500.00'))
    expect((await call(P.charlie, 'POST', '/round2/confirm', { holdId, paymentId: 'pay_CHARLIE999', receiptKey: k })).status).toBe(200)
    expect((await call(VOL, 'GET', '/verify/charlie')).json.flags).toEqual({ noText: false, paymentIdNotFound: false, amountNotFound: false })
  })

  it('volunteer_queue_lists_waiting_teams_oldest_first', async () => {
    const q = await call(VOL, 'GET', '/verify/queue')
    expect(q.json.map((x: { teamId: string }) => x.teamId)).toEqual(['alpha', 'charlie'])
    expect((await call(P.alpha, 'GET', '/verify/queue')).status).toBe(403)
  })

  it('rejecting_releases_the_slot_and_the_payment_id', async () => {
    const before = (await get<{ taken: number }>(key.ps('PS-1')))!.taken
    expect((await call(VOL, 'POST', '/verify/alpha/reject', { reason: 'Receipt is a screenshot' })).status).toBe(200)
    expect((await get<{ taken: number }>(key.ps('PS-1')))!.taken).toBe(before - 1)
    const team = await get<Team>(key.team('alpha'))
    expect(team?.round2).toBe('rejected')
    expect(team?.rejectionReason).toBe('Receipt is a screenshot')
    expect(await get(key.payment('pay_abc123xyz'))).toBeUndefined()
    expect((await call(P.alpha, 'GET', '/me/ticket')).status).toBe(404)
  })

  it('approving_issues_a_ticket_that_checks_in_once', async () => {
    expect((await call(VOL, 'POST', '/verify/charlie/approve')).status).toBe(200)
    expect((await call(VOL, 'POST', '/verify/charlie/approve')).status).toBe(409)
    const ticket = await call(P.charlie, 'GET', '/me/ticket')
    expect(ticket.status).toBe(200)
    const first = await call(VOL, 'POST', '/checkin', { qrToken: ticket.json.token })
    expect(first.json).toMatchObject({ ok: true, already: false, teamName: 'Team charlie' })
    const second = await call(VOL, 'POST', '/checkin', { qrToken: ticket.json.token })
    expect(second.json.already).toBe(true)
  })

  const taken = async (ps: string) => (await get<{ taken: number }>(key.ps(ps)))!.taken
  const round2 = async (t: string) => (await get<Team>(key.team(t)))?.round2
  const expire = async (t: string, minutesAgo: number) => put(key.hold(t), 'hold', { ...(await get<Hold>(key.hold(t)))!, expiresAt: Date.now() - minutesAgo * 60_000 })
  const paid = (id: string) => makePdf(`Razorpay receipt Payment ID ${id} Amount Rs 500.00`)

  it('a_team_that_paid_can_send_its_receipt_for_5_minutes_after_the_timer', async () => {
    const holdId = (await call(P.alpha, 'POST', '/round2/hold', { problemStatementId: 'PS-1' })).json.holdId
    await expire('alpha', 4)
    expect(await releaseExpiredHolds()).toBe(0)
    const hold = (await call(P.alpha, 'GET', '/me')).json.hold
    expect(hold.closesAt - hold.expiresAt).toBe(5 * 60_000)
    expect(Math.abs((await call(P.alpha, 'GET', '/me')).json.now - Date.now())).toBeLessThan(2000) // the pay timer needs it
    const k = await uploadReceipt(P.alpha, paid('pay_ALPHA1'))
    expect((await call(P.alpha, 'POST', '/round2/confirm', { holdId, paymentId: 'pay_ALPHA1', receiptKey: k })).status).toBe(200)
    expect(await round2('alpha')).toBe('pending_verification')
  })

  it('asking_for_a_new_receipt_keeps_the_slot_and_the_payment_id', async () => {
    const before = await taken('PS-1')
    expect((await call(P.alpha, 'POST', '/verify/alpha/request-receipt', { reason: 'cannot read it' })).status).toBe(403)
    expect((await call(VOL, 'POST', '/verify/alpha/request-receipt', { reason: 'The receipt cannot be read' })).status).toBe(200)
    expect(localOutbox.at(-1)).toMatchObject({ to: 'alpha@test.dev', subject: expect.stringContaining('new receipt') })
    expect(await releaseExpiredHolds(Date.now() + 24 * 3600_000)).toBe(0)
    expect(await taken('PS-1')).toBe(before)
    expect(await round2('alpha')).toBe('receipt_needed')
    expect(await get(key.payment('pay_alpha1'))).toBeDefined()
    expect((await call(P.alpha, 'GET', '/me')).json.hold).toMatchObject({ state: 'receipt_needed', receiptRequest: 'The receipt cannot be read', paymentId: 'pay_ALPHA1' })
    expect((await call(VOL, 'GET', '/verify/queue')).json).toEqual([])
    expect((await call(VOL, 'GET', '/verify/queue?status=receipt_needed')).json).toHaveLength(1)
    expect((await call(VOL, 'POST', '/verify/alpha/approve')).status).toBe(409)
    expect((await call(P.alpha, 'DELETE', '/round2/hold')).status).toBe(409)
  })

  it('a_new_receipt_goes_back_to_the_volunteers_and_can_correct_the_payment_id', async () => {
    const k = await uploadReceipt(P.alpha, paid('pay_ALPHA2'))
    expect((await call(P.alpha, 'POST', '/round2/receipt', { paymentId: 'pay_CHARLIE999', receiptKey: k })).json.error).toMatch(/already been used/)
    expect((await call(P.alpha, 'POST', '/round2/receipt', { paymentId: 'pay_ALPHA2', receiptKey: k })).status).toBe(200)
    expect(await get(key.payment('pay_alpha1'))).toBeUndefined()
    expect(await get(key.payment('pay_alpha2'))).toBeDefined()
    expect((await call(VOL, 'GET', '/verify/alpha')).json).toMatchObject({ state: 'pending', paymentId: 'pay_ALPHA2', receiptRequest: null, flags: { noText: false, paymentIdNotFound: false, amountNotFound: false } })
    // and once more with the same payment ID
    await call(VOL, 'POST', '/verify/alpha/request-receipt', { reason: 'Wrong page' })
    expect((await call(P.alpha, 'POST', '/round2/receipt', { paymentId: 'pay_alpha2', receiptKey: k })).status).toBe(200)
    expect((await call(P.alpha, 'POST', '/round2/receipt', { paymentId: 'pay_alpha2', receiptKey: k })).status).toBe(409)
  })

  it('a_team_that_never_sends_a_new_receipt_can_be_rejected', async () => {
    const before = await taken('PS-1')
    await call(VOL, 'POST', '/verify/alpha/request-receipt', { reason: 'Wrong page' })
    expect((await call(VOL, 'POST', '/verify/alpha/reject', { reason: 'No receipt came' })).status).toBe(200)
    expect(await taken('PS-1')).toBe(before - 1)
    expect(await get(key.payment('pay_alpha2'))).toBeUndefined()
  })

  it('a_team_that_paid_but_lost_its_slot_gets_one_without_paying_again', async () => {
    await call(P.alpha, 'POST', '/round2/hold', { problemStatementId: 'PS-1' })
    expect((await call(P.alpha, 'POST', '/round2/late', { problemStatementId: 'PS-1', paymentId: 'pay_ALPHA3', receiptKey: 'receipts/alpha/x.pdf' })).status).toBe(422)
    await expire('alpha', 6)
    expect(await releaseExpiredHolds()).toBe(1)
    const k = await uploadReceipt(P.alpha, paid('pay_ALPHA3'))
    const late = (ps: string, id = 'pay_ALPHA3') => call(P.alpha, 'POST', '/round2/late', { problemStatementId: ps, paymentId: id, receiptKey: k })
    // someone else took the last PS-1 slot meanwhile: never oversold
    await placeHold('racer1', 'PS-1', 10)
    expect((await late('PS-1')).json.error).toMatch(/No slots left/)
    expect(await taken('PS-1')).toBe(1)
    expect((await late('PS-2', 'pay_CHARLIE999')).json.error).toMatch(/already been used/)
    // a paid team is let in even after booking closes
    await call(ADMIN, 'PUT', '/admin/settings', { round2Open: false })
    const before = await taken('PS-2')
    expect((await late('PS-2')).status).toBe(200)
    await call(ADMIN, 'PUT', '/admin/settings', { round2Open: true })
    expect(await taken('PS-2')).toBe(before + 1)
    expect((await late('PS-2')).status).toBe(409)
    expect(await taken('PS-2')).toBe(before + 1)
    expect((await call(VOL, 'GET', '/verify/alpha')).json).toMatchObject({ state: 'pending', late: true, paymentId: 'pay_ALPHA3' })
    expect((await call(VOL, 'POST', '/verify/alpha/approve')).status).toBe(200)
  })

  it('the_late_route_is_only_for_teams_that_had_a_slot', async () => {
    expect((await call(as('racer5'), 'POST', '/round2/receipt-upload-url')).status).toBe(409)
    expect((await call(P.bravo, 'POST', '/round2/late', { problemStatementId: 'PS-2', paymentId: 'pay_BRAVO1', receiptKey: 'receipts/bravo/x.pdf' })).status).toBe(403)
  })

  it('forged_or_edited_tickets_are_refused', async () => {
    const forged = signToken({ t: 'charlie', k: 'ticket' }, 'wrong-secret-wrong-secret-wrong-secret')
    expect((await call(VOL, 'POST', '/checkin', { qrToken: forged })).status).toBe(422)
    const real = (await call(P.charlie, 'GET', '/me/ticket')).json.token as string
    const edited = Buffer.from(JSON.stringify({ t: 'alpha', k: 'ticket' })).toString('base64url') + '.' + real.split('.')[1]
    expect((await call(VOL, 'POST', '/checkin', { qrToken: edited })).status).toBe(422)
    expect((await call(P.charlie, 'POST', '/checkin', { qrToken: real })).status).toBe(403)
  })

  it('admin_can_export_teams_as_csv', async () => {
    const res = await call(ADMIN, 'GET', '/admin/teams?format=csv')
    expect(res.status).toBe(200)
    expect(String(res.json).split('\n')[0]).toContain('teamId,name,leaderEmail')
  })
})
