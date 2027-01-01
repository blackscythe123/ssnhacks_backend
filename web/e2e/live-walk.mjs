// Walks the event through the DEPLOYED pages in real Chrome: the team on a phone with slow mobile data, staff on a laptop.
// Started by k6/live.mjs (PHASES=browser), which makes the accounts and cleans up.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices } from '@playwright/test'

const [, , usersFile, SITE, API] = process.argv, here = dirname(fileURLToPath(import.meta.url))
const people = Object.fromEntries(JSON.parse(readFileSync(usersFile, 'utf8')).map((p) => [p.label, p]))
const [lead, admin, judge, vol] = ['load-team-000', 'load-admin', 'load-rev-0', 'load-vol-0'].map((l) => people[l])
const shots = join(here, 'shots'), fx = (f) => join(here, 'fixtures', f), TITLE = 'ZZ live test'
mkdirSync(shots, { recursive: true })
let bad = 0
const errors = []
const see = async (page, text, ms = 20_000) => { await page.getByText(text).first().waitFor({ timeout: ms }) }
async function step(name, fn) {
  const t = Date.now()
  try { await fn(); console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); throw e }
}
async function person(browser, who, phone, extra = {}) {
  const ctx = await browser.newContext({ ...(phone ? devices['Pixel 7'] : { viewport: { width: 1280, height: 800 } }), ...extra })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`))
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`) })
  if (phone) await (await ctx.newCDPSession(page)).send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 })
  await page.goto(SITE)
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password', { exact: true }).fill(who.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button', { name: 'Your account' }).waitFor({ timeout: 30_000 })
  return page
}
const to = (page, path) => page.goto(`${SITE}/#${path}`)
const call = async (who, method, path, body) => { const r = await fetch(API + path, { method, headers: { authorization: `Bearer ${who.token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`); return r.json() }

const browser = await chromium.launch({ channel: 'chrome' })
let camera
try {
  let a, t, j, v, token
  await step('admin signs in and saves settings', async () => {
    a = await person(browser, admin)
    await to(a, '/admin/settings')
    await a.getByLabel('Fee (₹)').fill('500'); await a.getByLabel('Payment link').fill('https://example.com/pay')
    await a.getByRole('button', { name: 'Save settings' }).click(); await see(a, 'Settings saved.')
  })
  await step('admin adds a problem statement', async () => {
    await to(a, '/admin/problems')
    await a.getByRole('button', { name: 'New problem statement' }).click()
    await a.getByLabel('ID').fill('ZZLOAD-WALK'); await a.getByLabel('Domain').fill('Test'); await a.getByLabel('Round 2 slots').fill('1')
    await a.getByLabel('Title').fill(TITLE); await a.getByLabel('Brief').fill('Test')
    await a.getByRole('button', { name: 'Add problem statement' }).click(); await a.getByRole('cell', { name: TITLE }).waitFor()
  })
  await step('phone: first page load and sign-in on slow data', async () => { t = await person(browser, lead, true) })
  await step('phone: team registers', async () => {
    await to(t, '/team')
    await t.getByLabel('Team name').fill('ZZ Live Walk'); await t.getByLabel('Full name').fill('Test Lead'); await t.getByLabel('Phone').fill('9876543210')
    await t.getByLabel('College').fill('SSN'); await t.getByLabel('Year of study').selectOption('3')
    await t.getByRole('button', { name: 'Register team' }).click(); await see(t, 'Team saved.')
  })
  await step('phone: project with PPT submitted', async () => {
    await to(t, '/submit')
    await t.getByLabel(TITLE).check()
    await t.getByLabel(/Demo video/).fill('https://youtu.be/jNQXAC9IVRw'); await t.getByLabel(/GitHub repository/).fill('https://github.com/zz/walk')
    await t.getByLabel(/Presentation/).setInputFiles(fx('deck.pdf'))
    await t.getByRole('button', { name: 'Submit project' }).click(); await see(t, 'Submission saved.', 40_000)
  })
  await step('reviewer signs in, is assigned the project', async () => {
    j = await person(browser, judge)
    await call(admin, 'POST', '/admin/review/assign', { reviewers: [judge.sub] }) // by name, so the other test reviewers are left out
    await j.reload(); await j.getByRole('link', { name: 'ZZ Live Walk' }).click()
  })
  await step('reviewer sees a real YouTube video play area and the PPT', async () => {
    const tab = j.getByRole('tab', { name: 'Demo video' }); await tab.click()
    await j.frameLocator('iframe[title^="Demo video"]').locator('video, .ytp-error, [class*=player]').first().waitFor({ timeout: 20_000 })
    await j.waitForTimeout(1500); await j.screenshot({ path: join(shots, 'live-video.png') })
    await j.getByRole('tab', { name: 'Presentation' }).click()
  })
  await step('reviewer scores', async () => {
    const boxes = j.getByRole('spinbutton'); for (let i = 0; i < 4; i++) await boxes.nth(i).fill('8')
    await j.getByRole('button', { name: 'Save score' }).click(); await see(j, 'Score saved.')
  })
  await step('admin publishes results and opens booking', async () => {
    await to(a, '/admin/judging'); await a.reload()
    await a.getByLabel('How many teams').fill('1'); await a.getByRole('button', { name: 'Select top 1' }).click()
    await a.getByRole('button', { name: 'Publish and email teams' }).click(); await see(a, '1 teams selected')
    await to(a, '/admin/settings'); await a.getByLabel(/Slot booking open/).check()
    await a.getByRole('button', { name: 'Save settings' }).click(); await a.getByRole('button', { name: 'Open slot booking' }).click(); await see(a, 'Settings saved.')
  })
  await step('phone: slot held, receipt sent', async () => {
    await to(t, '/round2'); await t.reload()
    await t.getByLabel(TITLE).check(); await t.getByRole('button', { name: 'Hold this slot and pay' }).click()
    await t.getByLabel('Payment ID').fill('pay_NIMBUS12345'); await t.getByLabel('Receipt (PDF)').setInputFiles(fx('receipt.pdf'))
    await t.screenshot({ path: join(shots, 'live-phone-pay.png') })
    await t.getByRole('button', { name: 'Confirm payment' }).click(); await see(t, 'A volunteer is checking payment', 40_000)
  })
  await step('volunteer approves', async () => {
    v = await person(browser, vol)
    await v.getByRole('link', { name: 'ZZ Live Walk' }).click()
    await see(v, 'The payment ID and fee were both found'); await v.getByRole('button', { name: 'Approve payment' }).click(); await see(v, 'approved.')
  })
  await step('phone: QR ticket shows', async () => {
    await to(t, '/ticket'); await t.reload()
    const qr = t.getByRole('img', { name: /Check-in QR code/ }); await qr.waitFor()
    await t.screenshot({ path: join(shots, 'live-phone-ticket.png') })
    // What the volunteer's camera will look at: the phone's own screen.
    const img = (await t.screenshot({ type: 'jpeg', quality: 95 })).toString('base64')
    const cam = await browser.newPage({ viewport: { width: 640, height: 480 } })
    await cam.setContent(`<body style="margin:0;background:#888;display:grid;place-items:center;height:480px"><img style="height:480px" src="data:image/jpeg;base64,${img}">`)
    writeFileSync(join(shots, 'camera.mjpeg'), await cam.screenshot({ type: 'jpeg', quality: 95 })); await cam.close()
  })
  await step('volunteer scans the phone with the camera', async () => {
    camera = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${join(shots, 'camera.mjpeg')}`] })
    const c = await person(camera, vol, false, { permissions: ['camera'] })
    await to(c, '/checkin')
    const start = c.getByRole('button', { name: /camera|scan/i }).first()
    if (await start.isVisible().catch(() => false)) await start.click()
    try { await see(c, 'is checked in.') } finally { await c.screenshot({ path: join(shots, 'live-scan.png') }) }
  })
  await step('admin sees the team checked in', async () => { await to(a, '/admin/teams'); await a.reload(); await see(a, 'Checked in 1') })
} catch {} finally { await browser.close(); await camera?.close() }
if (errors.length) { bad++; console.log('browser errors:', [...new Set(errors)].join(' | ')) } else console.log('ok   no errors in any page')
process.exit(bad ? 1 : 0)
