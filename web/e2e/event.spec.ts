import { expect, test, type Page } from '@playwright/test'

// One test walks the whole event, in order, through the real UI:
// admin setup -> two teams register and submit -> two judges score ->
// admin selects -> round 2 slot + payment -> volunteer approves -> ticket -> check-in.
const fx = (f: string) => `e2e/fixtures/${f}`
const shot = (page: Page, name: string) => page.screenshot({ path: `e2e/shots/${name}.png`, fullPage: true })

async function signInAs(page: Page, who: string) {
  await page.goto('/#/login')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/#/login')
  await page.getByRole('button', { name: who, exact: true }).click()
}

async function registerTeam(page: Page, name: string, lead: string) {
  await page.getByRole('link', { name: 'Team', exact: true }).click()
  await page.getByLabel('Team name').fill(name)
  const m = page.getByRole('region', { name: 'Member 1' })
  await m.getByLabel('Full name').fill(lead)
  await m.getByLabel('Phone').fill('9876543210')
  await m.getByLabel('College').fill('SSN College of Engineering')
  await m.getByLabel('Year of study').selectOption('3')
  await page.getByRole('button', { name: 'Add a member' }).click()
  const m2 = page.getByRole('region', { name: 'Member 2' })
  await m2.getByLabel('Full name').fill(`${lead} Jr`)
  await m2.getByLabel('Email').fill(`${name.toLowerCase().replace(/\s/g, '')}2@test.dev`)
  await m2.getByLabel('Phone').fill('9876500000')
  await m2.getByLabel('College').fill('SSN College of Engineering')
  await m2.getByLabel('Year of study').selectOption('2')
  await page.getByRole('button', { name: 'Register team' }).click()
  await expect(page.getByText('Team saved.')).toBeVisible()
}

test('the whole event works through the dashboard', async ({ page, browser }) => {
  // ---- admin sets up the event ----
  await signInAs(page, 'Admin')
  await expect(page.getByRole('heading', { name: 'Teams' })).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel('Fee (₹)').fill('500')
  await page.getByLabel('Payment link').fill('https://rzp.io/l/ssnhacks-test')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Settings saved.')).toBeVisible()

  await page.getByRole('link', { name: 'Problem statements' }).click()
  for (const [id, title, domain, cap] of [['IOT-01', 'Smart campus energy', 'IoT', '1'], ['AI-01', 'Clinic queue predictor', 'AI', '3']]) {
    await page.getByLabel('ID').fill(id!)
    await page.getByLabel('Domain').fill(domain!)
    await page.getByLabel('Round 2 slots').fill(cap!)
    await page.getByLabel('Title').fill(title!)
    await page.getByLabel('Brief').fill(`Build something useful for ${title}.`)
    await page.getByRole('button', { name: 'Add problem statement' }).click()
    await expect(page.getByRole('cell', { name: title! })).toBeVisible()
  }
  await shot(page, '01-admin-problems')

  // ---- team 1 registers and submits ----
  await signInAs(page, 'Participant (team lead)')
  await expect(page.getByText('Start by registering your team.')).toBeVisible()
  await shot(page, '02-participant-empty')
  await registerTeam(page, 'Team Nimbus', 'Asha Kumar')
  await page.getByRole('link', { name: 'Round 1 submission' }).click()
  await page.getByLabel('Smart campus energy').check()
  await page.getByLabel(/Demo video/).fill('https://youtu.be/nimbus123')
  await page.getByLabel(/GitHub repository/).fill('https://gitlab.com/nimbus/app')
  await page.getByLabel(/Presentation/).setInputFiles(fx('deck.pdf'))
  await page.getByRole('button', { name: 'Submit project' }).click()
  await expect(page.getByRole('alert')).toContainText('github')
  await page.getByLabel(/GitHub repository/).fill('https://github.com/nimbus/app')
  await page.getByLabel(/Presentation/).setInputFiles(fx('not-a-pdf.pdf'))
  await page.getByRole('button', { name: 'Submit project' }).click()
  await expect(page.getByRole('alert')).toContainText('must be a PDF')
  await page.getByLabel(/Presentation/).setInputFiles(fx('deck.pdf'))
  await page.getByLabel(/Live link/).fill('https://nimbus.vercel.app')
  await page.getByRole('button', { name: 'Submit project' }).click()
  await expect(page.getByText('Submission saved.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'View the PPT you submitted' })).toBeVisible()
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByText('Your project is with the judges.')).toBeVisible()
  await shot(page, '03-participant-submitted')

  // ---- team 2 ----
  await signInAs(page, 'Second participant')
  await registerTeam(page, 'Team Comet', 'Ravi Shankar')
  await page.getByRole('link', { name: 'Round 1 submission' }).click()
  await page.getByLabel('Clinic queue predictor').check()
  await page.getByLabel(/Demo video/).fill('https://drive.google.com/file/d/comet/view')
  await page.getByLabel(/GitHub repository/).fill('https://github.com/comet/app')
  await page.getByLabel(/Presentation/).setInputFiles(fx('deck.pdf'))
  await page.getByRole('button', { name: 'Submit project' }).click()
  await expect(page.getByText('Submission saved.')).toBeVisible()

  // ---- reviewers sign in once so they can be assigned ----
  await signInAs(page, 'Reviewer')
  await expect(page.getByText('Nothing is assigned to you yet.')).toBeVisible()
  await signInAs(page, 'Second reviewer')
  await signInAs(page, 'Admin')
  await page.getByRole('link', { name: 'Judging and results' }).click()
  await expect(page.getByText('2 reviewers have signed in')).toBeVisible()
  await page.getByRole('button', { name: 'Assign submissions' }).click()
  await expect(page.getByText('Assigned 2 submissions, 2 reviewers each.')).toBeVisible()

  // ---- both reviewers score both teams (Nimbus higher) ----
  const sheet: Record<string, string[]> = { 'Team Nimbus': ['9', '8', '9', '8'], 'Team Comet': ['6', '5', '6', '7'] }
  for (const who of ['Reviewer', 'Second reviewer']) {
    await signInAs(page, who)
    await expect(page.getByText('0 of 2 scored.')).toBeVisible()
    for (const team of Object.keys(sheet)) {
      await page.getByRole('link', { name: team }).click()
      await expect(page.getByRole('link', { name: 'Watch the demo video' })).toBeVisible()
      const boxes = page.getByRole('spinbutton')
      for (let i = 0; i < 4; i++) await boxes.nth(i).fill(sheet[team]![i]!)
      if (who === 'Reviewer' && team === 'Team Nimbus') await shot(page, '04-reviewer-scoring')
      await page.getByRole('button', { name: 'Save score' }).click()
      await expect(page.getByText('Score saved.')).toBeVisible()
      await page.getByRole('link', { name: 'Back to list' }).click()
    }
    await expect(page.getByText('2 of 2 scored.')).toBeVisible()
  }

  // ---- admin ranks, selects the top 1, opens round 2 ----
  await signInAs(page, 'Admin')
  await page.getByRole('link', { name: 'Judging and results' }).click()
  const firstRow = page.getByRole('row').nth(1)
  await expect(firstRow).toContainText('Team Nimbus')
  await page.getByLabel('How many teams').fill('1')
  await page.getByRole('button', { name: 'Select top 1' }).click()
  await expect(page.getByText('1 teams selected, 1 not selected. Emails queued.')).toBeVisible()
  await shot(page, '05-admin-results')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel(/Slot booking open/).check()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Settings saved.')).toBeVisible()

  // ---- the team that was not selected is told so ----
  await signInAs(page, 'Second participant')
  await expect(page.getByText('Your team was not selected for round 2.')).toBeVisible()

  // ---- team 1 holds a slot and confirms payment ----
  await signInAs(page, 'Participant (team lead)')
  await expect(page.getByText("You're through to round 2!")).toBeVisible()
  await page.getByRole('link', { name: 'Round 2' }).click()
  await expect(page.getByText('1 left')).toBeVisible()
  await page.getByLabel('Smart campus energy').check()
  await page.getByRole('button', { name: 'Hold this slot and pay' }).click()
  await expect(page.getByRole('heading', { name: 'Pay to keep your slot' })).toBeVisible()
  await expect(page.locator('.big-clock')).toHaveText(/^(09|10):\d\d$/)
  await expect(page.getByRole('link', { name: 'Open the payment page' })).toHaveAttribute('href', 'https://rzp.io/l/ssnhacks-test')
  await shot(page, '06-round2-hold')
  await page.getByLabel('Payment ID').fill('pay_NIMBUS12345')
  await page.getByLabel('Receipt (PDF)').setInputFiles(fx('receipt.pdf'))
  await page.getByRole('button', { name: 'Confirm payment' }).click()
  await expect(page.getByText('A volunteer is checking payment pay_NIMBUS12345')).toBeVisible()

  // ---- volunteer checks and approves ----
  await signInAs(page, 'Volunteer')
  await expect(page.getByRole('heading', { name: 'Payments to check' })).toBeVisible()
  await expect(page.getByText('Looks fine')).toBeVisible()
  await page.getByRole('link', { name: 'Team Nimbus' }).click()
  await expect(page.getByText('The payment ID and fee were both found in the receipt text.')).toBeVisible()
  await shot(page, '07-volunteer-verify')
  await page.getByRole('button', { name: 'Approve payment' }).click()
  await expect(page.getByText('Team Nimbus approved.')).toBeVisible()

  // ---- team 1 sees its ticket ----
  await signInAs(page, 'Participant (team lead)')
  await expect(page.getByText("You're in.")).toBeVisible()
  await page.getByRole('link', { name: 'Ticket', exact: true }).click()
  await expect(page.getByRole('img', { name: /Check-in QR code for Team Nimbus/ })).toBeVisible()
  await shot(page, '08-ticket')
  const token = await page.evaluate(async () => {
    const s = JSON.parse(localStorage.getItem('ssnhacks.session')!)
    const r = await fetch('http://localhost:3001/me/ticket', { headers: { 'x-dev-user': `${s.sub}|${s.email}|${s.roles.join(',')}` } })
    return (await r.json()).token as string
  })

  // ---- volunteer checks the team in (pasted code; camera is not available headless) ----
  await signInAs(page, 'Volunteer')
  await page.getByRole('link', { name: 'Check-in', exact: true }).click()
  await page.getByLabel('Or paste the ticket code').fill(token)
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByText('Team Nimbus is checked in.')).toBeVisible()
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByText(/Team Nimbus was already checked in/)).toBeVisible()
  await page.getByLabel('Or paste the ticket code').fill(token.slice(0, -3) + 'abc')
  await page.getByRole('button', { name: 'Check in' }).click()
  await expect(page.getByRole('alert')).toContainText('Not a valid SSN Hacks ticket')

  // ---- admin sees the final state ----
  await signInAs(page, 'Admin')
  await expect(page.getByText('2 registered, 2 submitted, 1 selected, 1 confirmed, 1 checked in.')).toBeVisible()
  await shot(page, '09-admin-teams')

  // ---- phone layout ----
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signInAs(phone, 'Participant (team lead)')
  await expect(phone.getByText("You're in.")).toBeVisible()
  await shot(phone, '10-phone-overview')
  await phone.close()
})
