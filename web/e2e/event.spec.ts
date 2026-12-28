import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// One test walks the whole event, in order, through the real UI:
// admin setup -> two teams register and submit -> two judges score ->
// admin selects -> round 2 slot + payment -> volunteer approves -> ticket -> check-in.
const fx = (f: string) => `e2e/fixtures/${f}`
/** Screenshot in both themes, and check each one is readable and labelled (WCAG AA). */
async function shot(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
    await page.waitForTimeout(250) // let colour transitions finish before measuring contrast
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).exclude('iframe').analyze()
    const problems = violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target} ${n.failureSummary?.split('\n')[1]?.trim()}`))
    expect.soft(problems, `${name} ${scheme}`).toEqual([])
    await page.screenshot({ path: `e2e/shots/${name}-${scheme}.png`, fullPage: true })
  }
}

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
  test.setTimeout(150_000) // about 40 screens are also checked for accessibility
  // ---- admin sets up the event ----
  await page.goto('/#/login')
  await shot(page, '00-login')
  await signInAs(page, 'Admin')
  await expect(page.getByRole('heading', { name: 'Teams' })).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel('Fee (₹)').fill('500')
  await page.getByLabel('Payment link').fill('https://rzp.io/l/ssnhacks-test')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Settings saved.')).toBeVisible()
  await shot(page, '01-admin-settings')

  await page.getByRole('link', { name: 'Problem statements' }).click()
  for (const [id, title, domain, cap] of [['IOT-01', 'Smart campus energy', 'IoT', '1'], ['AI-01', 'Clinic queue predictor', 'AI', '3']]) {
    await page.getByRole('button', { name: 'New problem statement' }).click()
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
  const fresh = page.waitForResponse((r) => r.url().endsWith('/submissions/me') && r.request().method() === 'GET')
  const opened = page.context().waitForEvent('request', (r) => r.url().includes('/local-files'))
  await page.getByRole('button', { name: 'View the PPT you submitted' }).click()
  expect((await fresh).ok()).toBe(true)
  expect((await (await opened).response())?.status()).toBe(200)
  for (const tab of page.context().pages()) if (tab !== page) await tab.close()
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
  await expect(page.getByText('2 reviewers have signed in. Every submission')).toBeVisible()
  await page.getByRole('button', { name: 'Assign them' }).click()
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
      await expect(page.getByText(`Total${sheet[team]!.reduce((a, x) => a + Number(x), 0)}of 40`)).toBeVisible()
      if (who === 'Reviewer' && team === 'Team Nimbus') {
        await expect(page.getByText('This browser cannot show PDFs inside the page.')).toBeVisible() // the test browser has no PDF viewer, like most phones
        await page.evaluate(() => Object.defineProperty(navigator, 'pdfViewerEnabled', { value: true }))
        await page.getByRole('tab', { name: 'Demo video' }).click()
        await expect(page.getByTitle('Demo video from Team Nimbus')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/nimbus123')
        await page.getByRole('tab', { name: 'Presentation' }).click()
        await expect(page.getByTitle('Presentation from Team Nimbus')).toHaveAttribute('src', /local-files/)
        await shot(page, '04-reviewer-scoring')
      }
      await page.getByRole('button', { name: 'Save score' }).click()
      await expect(page.getByText('Score saved.')).toBeVisible()
      if (team === 'Team Nimbus') await expect(page.getByRole('link', { name: 'Next: Team Comet' })).toBeVisible()
      else await expect(page.getByText('That was the last one.')).toBeVisible()
      await page.getByRole('link', { name: 'Back to list' }).click()
    }
    await expect(page.getByText('2 of 2 scored.')).toBeVisible()
    await page.getByText('To score 0').click()
    await expect(page.getByText('You have scored everything.')).toBeVisible()
    await page.getByText('Scored 2', { exact: true }).click()
    await expect(page.getByRole('link', { name: 'Team Comet' })).toBeVisible()
    if (who === 'Reviewer') await shot(page, '04-reviewer-list')
  }

  // ---- admin ranks, selects the top 1, opens round 2 ----
  await signInAs(page, 'Admin')
  await page.getByRole('link', { name: 'Judging and results' }).click()
  const firstRow = page.getByRole('row').nth(1)
  await expect(firstRow).toContainText('Team Nimbus')
  await page.getByLabel('How many teams').fill('1')
  await page.getByRole('button', { name: 'Select top 1' }).click()
  // Results go out by email, so nothing is published before a second yes.
  await expect(page.getByText('emails cannot be taken back')).toBeVisible()
  await expect(page.getByText('Emails queued')).toHaveCount(0)
  await page.getByRole('button', { name: 'Publish and email teams' }).click()
  await expect(page.getByText('1 teams selected, 1 not selected. Emails queued.')).toBeVisible()
  await shot(page, '05-admin-results')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel(/Slot booking open/).check()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await page.getByRole('button', { name: 'Open slot booking' }).click()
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
  await expect(page.getByText('ID and amount found')).toBeVisible()
  await page.getByRole('link', { name: 'Team Nimbus' }).click()
  await expect(page.getByText('The payment ID and fee were both found in the receipt text.')).toBeVisible()
  await shot(page, '07-volunteer-verify')
  // the first receipt is not good enough: the team sends another one and keeps its slot
  await page.getByRole('button', { name: 'Ask for a new receipt…' }).click()
  await page.getByText('The receipt cannot be read').click()
  await shot(page, '07-volunteer-ask')
  await page.getByRole('button', { name: 'Ask for a new receipt', exact: true }).click()
  await expect(page.getByText('Asked Team Nimbus for a new receipt.')).toBeVisible()
  await page.getByRole('link', { name: 'Back to the queue' }).click()
  await expect(page.getByText('Asked: The receipt cannot be read')).toBeVisible()
  await signInAs(page, 'Participant (team lead)')
  await expect(page.getByText('We need a new receipt: The receipt cannot be read.')).toBeVisible()
  await page.getByRole('link', { name: 'Send a new receipt' }).click()
  await expect(page.getByLabel('Payment ID')).toHaveValue('pay_NIMBUS12345')
  await expect(page.getByRole('link', { name: 'Open the payment page' })).toHaveCount(0)
  await shot(page, '07-team-new-receipt')
  await page.getByLabel('Receipt (PDF)').setInputFiles(fx('receipt.pdf'))
  await page.getByRole('button', { name: 'Send new receipt' }).click()
  await expect(page.getByText('A volunteer is checking payment pay_NIMBUS12345')).toBeVisible()
  await signInAs(page, 'Volunteer')
  await page.getByRole('link', { name: 'Team Nimbus' }).click()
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
  for (const t of ['Registered 2', 'Submitted 2', 'Selected 1', 'Confirmed 1', 'Checked in 1']) await expect(page.getByRole('radiogroup').getByText(t, { exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download CSV' }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('Team Nimbus')
  expect(csv.trim().split('\n')).toHaveLength(3)
  await shot(page, '09-admin-teams')
  await page.getByRole('button', { name: 'Team Nimbus' }).click()
  await expect(page.getByRole('dialog').getByText('Asha Kumar Jr')).toBeVisible()
  await shot(page, '09-admin-team-open')

  // ---- phone layout ----
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: 'http://localhost:5174' })
  const phone = await mobile.newPage()
  await signInAs(phone, 'Participant (team lead)')
  await expect(phone.getByText("You're in.")).toBeVisible()
  await shot(phone, '10-phone-overview')
  await phone.getByRole('button', { name: 'Open menu' }).click()
  await phone.getByRole('link', { name: 'Team', exact: true }).click()
  await expect(phone.getByRole('heading', { name: 'Your team' })).toBeVisible()
  await expect(phone.getByRole('link', { name: 'Team', exact: true })).not.toBeInViewport()
  for (const [who, path] of [['Participant (team lead)', '/team'], ['Admin', '/admin/teams'], ['Admin', '/admin/judging'], ['Volunteer', '/checkin'], ['Reviewer', '/review']] as const) {
    await signInAs(phone, who)
    await expect(phone.getByRole('button', { name: 'Your account' })).toBeVisible()
    await phone.goto(`/#${path}`)
    await expect(phone.getByRole('heading', { level: 1 })).toBeVisible()
    expect(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0)
    await shot(phone, `11-phone${path.replaceAll('/', '-')}`)
  }
  await mobile.close()
})
