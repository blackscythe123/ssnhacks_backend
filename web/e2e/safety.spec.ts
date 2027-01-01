import { expect, test, type Page } from '@playwright/test'
import { scan } from '../src/scan'

// Mistakes that would cost a team its money, slot or score. The API is faked at the network edge.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const SETTINGS = { round1Open: true, round1Deadline: null, round2Open: false, holdMinutes: 10, feeAmount: 500, paymentLink: 'https://rzp.io/x', maxTeamSize: 4, reviewersPerTeam: 2, criteria: [{ id: 'idea', label: 'Idea', max: 10 }] }
const TEAM = { teamId: 'a', name: 'Team A', leaderEmail: 'a@test.dev', members: [], round1Result: 'selected', round2: 'none', submitted: true, reviews: 2, createdAt: '2026-12-28T00:00:00Z', problemStatementId: 'P1', paymentId: null }

async function open(page: Page, role: string, path: string, answer: (call: string) => unknown) {
  const calls: string[] = []
  await page.route('http://localhost:3001/**', async (r) => {
    const call = `${r.request().method()} ${new URL(r.request().url()).pathname}`
    if (call.startsWith('OPTIONS')) return r.fulfill({ status: 200, headers: CORS })
    calls.push(call)
    const json = answer(call) ?? (call === 'GET /me' ? me() : undefined)
    return json === undefined ? r.abort('connectionreset') : r.fulfill({ headers: CORS, json })
  })
  await page.addInitScript((role) => localStorage.setItem('ssnhacks.session', JSON.stringify({ mode: 'dev', sub: 's', email: 'zz@test.dev', roles: [role] })), role)
  const me = (team: object | null = null, settings: object = {}) => ({ user: { sub: 's', email: 'zz@test.dev', roles: [role] }, team, submission: null, hold: null, settings: { ...SETTINGS, ...settings } })
  await page.goto(`/#${path}`)
  return { calls, me }
}

test('a_lost_connection_never_shows_one_teams_receipt_with_another_teams_approve_button', async ({ page }) => {
  const item = (id: string) => ({ teamId: id, teamName: `Team ${id.toUpperCase()}`, problemStatement: 'P', state: 'pending', paymentId: `pay_${id}`, submittedAt: null, flags: {} })
  await open(page, 'volunteer', '/verify/a', (c) => c === 'GET /verify/queue' ? [item('a'), item('b')]
    : c === 'GET /verify/a' ? { ...item('a'), leaderEmail: 'a@test.dev', members: [], receiptText: '', receiptUrl: null, feeAmount: 500 }
    : c === 'POST /verify/a/approve' ? { ok: true } : undefined)
  await page.getByRole('button', { name: 'Approve payment' }).click()
  await page.getByRole('link', { name: 'Next: Team B' }).click()
  await expect(page.getByRole('alert')).toContainText('Could not reach the server')
  await expect(page.getByText('pay_a')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Approve payment' })).toHaveCount(0)
})

test('a_ticket_still_in_view_is_counted_once', () => {
  let seen = { token: '', at: 0 }, sent = 0
  const show = (token: string, now: number) => { const r = scan(seen, token, now); seen = r.seen; if (r.isNew) sent++ }
  for (let t = 10_000; t <= 40_000; t += 100) show('team-a', t) // held up for 30 seconds
  expect(sent).toBe(1)
  show('team-b', 40_100); expect(sent).toBe(2)
  show('team-b', 45_000); expect(sent).toBe(3) // away for almost 5 seconds, then shown again
})

test('leaving_with_unsaved_scores_asks_first', async ({ page }) => {
  await open(page, 'reviewer', '/review/a', (c) => c === 'GET /review/assignments' ? []
    : c === 'GET /review/submissions/a' ? { teamId: 'a', teamName: 'Team A', problemStatement: null, videoUrl: 'https://youtu.be/x', repoUrl: 'https://github.com/a/b', deployedUrl: null, pptUrl: 'about:blank', criteria: SETTINGS.criteria, myReview: null }
    : c.startsWith('PUT') ? { ok: true } : undefined)
  await page.getByRole('spinbutton').fill('7')
  page.once('dialog', (d) => { expect(d.message()).toContain('has not been saved'); void d.dismiss() })
  await page.getByRole('link', { name: 'Back to list' }).click()
  await expect(page.getByRole('spinbutton')).toHaveValue('7')
  await expect(page).toHaveURL(/#\/review\/a$/)
  await page.getByRole('button', { name: 'Save score' }).click()
  await expect(page.getByText('Score saved.')).toBeVisible()
  page.on('dialog', () => { throw new Error('asked after saving') })
  await page.getByRole('link', { name: 'Back to list' }).click()
  await expect(page.getByText('Nothing is assigned to you yet.')).toBeVisible()
})

test('a_saved_message_goes_away_when_the_team_is_edited_again', async ({ page }) => {
  const member = { name: 'A', email: 'a@test.dev', phone: '9876543210', college: 'SSN', year: '3' }
  const { me } = await open(page, 'participant', '/team', (c) => c === 'GET /me' ? me({ ...TEAM, members: [member] }) : { ok: true })
  await page.getByLabel('Team name').fill('Team AA')
  await page.getByRole('button', { name: 'Save team' }).click()
  await expect(page.getByText('Team saved.')).toBeVisible()
  await page.getByLabel('Full name').fill('B')
  await expect(page.getByText('Team saved.')).toHaveCount(0)
})

for (const round2 of ['released', 'rejected']) {
  test(`a_team_whose_slot_was_${round2}_is_told_not_to_pay_twice`, async ({ page }) => {
    const { me } = await open(page, 'participant', '/round2', (c) => c === 'GET /me' ? me({ ...TEAM, round2 }, { round2Open: true }) : [])
    await expect(page.getByText('Do not pay again.')).toBeVisible()
  })
}

test('refresh_slots_notices_that_booking_has_opened', async ({ page }) => {
  let round2Open = false
  const { me } = await open(page, 'participant', '/round2', (c) => c === 'GET /me' ? me(TEAM, { round2Open }) : [{ psId: 'P1', title: 'Clinic queue', domain: 'AI', brief: '', capacity: 1, taken: 0, slotsLeft: 1 }])
  await expect(page.getByLabel('Clinic queue')).toBeDisabled()
  round2Open = true
  await page.getByRole('button', { name: 'Refresh slots' }).click()
  await expect(page.getByLabel('Clinic queue')).toBeEnabled()
})

test('publishing_warns_about_unscored_teams_and_never_drops_a_team_with_a_slot', async ({ page }) => {
  const teams = [{ ...TEAM, round2: 'confirmed' }, { ...TEAM, teamId: 'b', name: 'Team B', round2: 'confirmed' }, { ...TEAM, teamId: 'c', name: 'Team C', round1Result: 'pending', reviews: 0 }]
  const ranked = ['a', 'b'].map((id, i) => ({ rank: i + 1, teamId: id, teamName: `Team ${id.toUpperCase()}`, normalized: 1 - i, rawMean: 9, reviews: 2, round1Result: 'selected' }))
  const { calls } = await open(page, 'admin', '/admin/judging', (c) => c === 'GET /admin/teams' ? teams : c === 'GET /admin/results' ? ranked : c === 'GET /admin/settings' ? SETTINGS : c === 'GET /admin/reviewers' ? [] : undefined)
  await expect(page.getByLabel('How many teams')).toHaveValue('2') // what is already published, not the default 30
  await page.getByLabel('How many teams').fill('1')
  await page.getByRole('button', { name: 'Select top 1' }).click()
  await expect(page.getByText('1 submitted team has no score.')).toBeVisible()
  await expect(page.getByText('already have a round 2 slot: Team B')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish and email teams' })).toBeDisabled()
  expect(calls.filter((c) => c.startsWith('POST'))).toEqual([])
})

test('booking_cannot_open_without_a_fee_and_payment_link', async ({ page }) => {
  await open(page, 'admin', '/admin/settings', (c) => c === 'GET /admin/settings' ? { ...SETTINGS, feeAmount: null, paymentLink: '' } : undefined)
  await page.getByLabel(/Slot booking open/).check()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Set the fee and the payment link first.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open slot booking' })).toBeDisabled()
})

test('when_the_timer_ends_a_team_can_still_send_a_receipt_but_is_not_sent_to_pay', async ({ page }) => {
  const now = Date.now()
  const hold = { holdId: 'h', psId: 'P1', state: 'held', expiresAt: now - 60_000, closesAt: now + 240_000 }
  const { me } = await open(page, 'participant', '/round2', (c) => c === 'GET /me' ? { ...me({ ...TEAM, round2: 'held' }, { round2Open: true }), hold } : [])
  await expect(page.getByRole('heading', { name: 'Time to pay is over' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm payment' })).toBeEnabled()
  await expect(page.getByRole('link', { name: 'Open the payment page' })).toHaveCount(0)
})

test('a_team_that_already_paid_sends_its_receipt_without_the_pay_step_even_after_booking_closes', async ({ page }) => {
  let sent = false
  const { me, calls } = await open(page, 'participant', '/round2', (c) => {
    if (c === 'GET /me') return me({ ...TEAM, round2: sent ? 'pending_verification' : 'released' }, { round2Open: false })
    if (c === 'POST /round2/receipt-upload-url') return { key: 'receipts/s/x.pdf', uploadUrl: 'http://localhost:3001/put' }
    if (c === 'POST /round2/late') sent = true
    return c.startsWith('GET') ? [{ psId: 'P1', title: 'Clinic queue', domain: 'AI', brief: '', capacity: 1, taken: 0, slotsLeft: 1 }] : { ok: true }
  })
  await expect(page.getByLabel('Clinic queue')).toBeDisabled()
  await expect(page.getByText('Slot booking is closed.')).toBeVisible()
  await page.getByLabel('I have already paid').check()
  await page.getByLabel('Clinic queue').check()
  await page.getByLabel('Payment ID').fill('pay_LATE123')
  await page.getByLabel('Receipt (PDF)').setInputFiles('e2e/fixtures/receipt.pdf')
  await page.screenshot({ path: 'e2e/shots/06-late-payment.png', fullPage: true })
  await page.getByRole('button', { name: 'Send payment for this slot' }).click()
  await expect(page.getByText('A volunteer is checking payment')).toBeVisible()
  expect(calls).not.toContain('POST /round2/hold')
})

test('a_phone_with_a_wrong_clock_still_shows_the_right_time_left_and_the_pay_button', async ({ page }) => {
  const real = Date.now()
  await page.clock.setSystemTime(real + 11 * 60_000) // this phone runs 11 minutes fast
  const hold = { holdId: 'h', psId: 'P1', state: 'held', expiresAt: real + 10 * 60_000, closesAt: real + 15 * 60_000 }
  await open(page, 'participant', '/round2', (c) => c === 'GET /me'
    ? { user: { sub: 's', email: 'zz@test.dev', roles: ['participant'] }, team: { ...TEAM, round2: 'held' }, submission: null, hold, settings: { ...SETTINGS, round2Open: true }, now: real } : [])
  await expect(page.getByRole('heading', { name: 'Pay to keep your slot' })).toBeVisible()
  await expect(page.locator('.big-clock')).toHaveText(/^(09:5\d|10:00)$/)
})
