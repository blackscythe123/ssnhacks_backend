// Walks the event on the DEPLOYED system with throwaway zz-smoke users, then removes them.
// Usage: AWS_PROFILE=... node web/e2e/live-smoke.mjs   (refuses to run if the table has any data)
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const here = dirname(fileURLToPath(import.meta.url))
const env = { ...process.env, AWS_REGION: 'ap-south-1', AWS_PAGER: '' }
const aws = (...a) => { const o = execFileSync('aws', [...a, '--region', 'ap-south-1', '--output', 'json'], { env, encoding: 'utf8' }); return o.trim() ? JSON.parse(o) : null }
const out = Object.fromEntries(aws('cloudformation', 'describe-stacks', '--stack-name', 'ssnhacks').Stacks[0].Outputs.map((o) => [o.OutputKey, o.OutputValue]))
const table = 'ssnhacks-main', files = out.WebBucketName.replace('-web-', '-files-')
if (aws('dynamodb', 'scan', '--table-name', table, '--select', 'COUNT').Count) throw new Error('The table has data. This test only runs on an empty system.')

// Cleanup empties the table, so never run while real people could be using the site.
if (aws('cognito-idp', 'list-users', '--user-pool-id', out.UserPoolId, '--limit', '1').Users.length) throw new Error('Real accounts exist. This test only runs on an empty system.')

let bad = 0
const ok = (name, pass, extra = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ${extra}`}`); if (!pass) bad++ }
const users = {}
function addUser(name, group) {
  const email = `zz-smoke-${name}@example.com`, password = `Aa1!${randomBytes(12).toString('hex')}`
  aws('cognito-idp', 'admin-create-user', '--user-pool-id', out.UserPoolId, '--username', email, '--message-action', 'SUPPRESS', '--user-attributes', `Name=email,Value=${email}`, 'Name=email_verified,Value=true')
  users[name] = { email }
  aws('cognito-idp', 'admin-set-user-password', '--user-pool-id', out.UserPoolId, '--username', email, '--password', password, '--permanent')
  if (group) aws('cognito-idp', 'admin-add-user-to-group', '--user-pool-id', out.UserPoolId, '--username', email, '--group-name', group)
  const r = aws('cognito-idp', 'admin-initiate-auth', '--user-pool-id', out.UserPoolId, '--client-id', out.UserPoolClientId, '--auth-flow', 'ADMIN_USER_PASSWORD_AUTH', '--auth-parameters', `USERNAME=${email},PASSWORD=${password}`).AuthenticationResult
  users[name].tokens = { idToken: r.IdToken, refreshToken: r.RefreshToken, expiresAt: Date.now() + r.ExpiresIn * 1000 }
}
async function call(name, method, path, body) {
  const res = await fetch(out.ApiUrl + path, { method, headers: { ...(name ? { authorization: `Bearer ${users[name].tokens.idToken}` } : {}), 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  const text = await res.text()
  let json; try { json = JSON.parse(text) } catch { json = text }
  return { status: res.status, json }
}
const step = async (label, name, method, path, body, want = [200, 201]) => { const r = await call(name, method, path, body); ok(label, want.includes(r.status), `${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); return r.json }

const browser = await chromium.launch()
try {
  for (const [n, g] of [['lead'], ['admin', 'admin'], ['judge', 'reviewer'], ['vol', 'volunteer']]) addUser(n, g)
  ok('health', (await call(null, 'GET', '/health')).status === 200)
  ok('signed-out request refused', (await call(null, 'GET', '/me')).status === 401)
  const spoof = await fetch(`${out.ApiUrl}/me`, { headers: { 'x-dev-user': 'x|x@x|admin' } })
  ok('local login bypass is dead in production', spoof.status === 401, spoof.status)
  await step('participant refused on admin route', 'lead', 'PUT', '/admin/settings', { round2Open: true }, [403])
  await step('admin saves settings', 'admin', 'PUT', '/admin/settings', { feeAmount: 500, paymentLink: 'https://example.com/pay', reviewersPerTeam: 1 })
  await step('admin adds a problem statement', 'admin', 'PUT', '/admin/problem-statements', { psId: 'ZZ-SMOKE', title: 'ZZ smoke test', domain: 'Test', brief: '', capacity: 1 })

  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(out.DashboardUrl)
  await page.getByLabel('Password', { exact: true }).waitFor()
  ok('live site shows the real sign-in, not the test role picker', (await page.getByRole('button', { name: 'Admin' }).count()) === 0)
  await page.evaluate((s) => localStorage.setItem('ssnhacks.session', JSON.stringify(s)), { mode: 'cognito', email: users.lead.email, tokens: users.lead.tokens })
  await page.goto(`${out.DashboardUrl}/#/team`); await page.reload()
  await page.getByLabel('Team name').fill('ZZ Smoke')
  await page.getByLabel('Full name').fill('Smoke Lead'); await page.getByLabel('Phone').fill('9876543210')
  await page.getByLabel('College').fill('SSN'); await page.getByLabel('Year of study').selectOption('3')
  await page.getByRole('button', { name: 'Register team' }).click()
  await page.getByText('Team saved.').waitFor(); ok('browser: team registered', true)
  await page.getByRole('link', { name: 'Round 1 submission' }).click()
  await page.getByLabel('ZZ smoke test').check()
  await page.getByLabel(/Demo video/).fill('https://youtu.be/zzsmoke'); await page.getByLabel(/GitHub repository/).fill('https://github.com/zz/smoke')
  await page.getByLabel(/Presentation/).setInputFiles(join(here, 'fixtures/deck.pdf'))
  await page.getByRole('button', { name: 'Submit project' }).click()
  await page.getByText('Submission saved.').waitFor(); ok('browser: PPT uploaded to S3 and submission saved', true)

  await step('judge signs in', 'judge', 'GET', '/me')
  await step('admin assigns', 'admin', 'POST', '/admin/review/assign', {})
  const [mine] = await step('judge sees the submission', 'judge', 'GET', '/review/assignments')
  const detail = await step('judge opens it', 'judge', 'GET', `/review/submissions/${mine.teamId}`)
  const ppt = await fetch(detail.pptUrl)
  ok('judge can download the PPT from S3', ppt.ok && (await ppt.text()).startsWith('%PDF'), ppt.status)
  ok('the file is private without its signed link', (await fetch(detail.pptUrl.split('?')[0])).status === 403)
  await step('judge scores', 'judge', 'PUT', `/review/submissions/${mine.teamId}/score`, { scores: { idea: 8, build: 8, tech: 8, pitch: 8 } })
  await step('admin selects', 'admin', 'POST', '/admin/results/select', { count: 1, notify: false })
  await step('admin opens round 2', 'admin', 'PUT', '/admin/settings', { round2Open: true })

  await page.goto(`${out.DashboardUrl}/#/round2`); await page.reload()
  await page.getByLabel('ZZ smoke test').check()
  await page.getByRole('button', { name: 'Hold this slot and pay' }).click()
  await page.getByLabel('Payment ID').fill('pay_NIMBUS12345')
  await page.getByLabel('Receipt (PDF)').setInputFiles(join(here, 'fixtures/receipt.pdf'))
  await page.getByRole('button', { name: 'Confirm payment' }).click()
  await page.getByText('A volunteer is checking payment').waitFor(); ok('browser: slot held and payment confirmed', true)
  const v = await step('volunteer opens the payment', 'vol', 'GET', `/verify/${mine.teamId}`)
  ok('receipt text read on Lambda with no flags', v.flags && !Object.values(v.flags).some(Boolean), JSON.stringify(v.flags))
  await step('volunteer approves', 'vol', 'POST', `/verify/${mine.teamId}/approve`)
  const t = await step('ticket issued', 'lead', 'GET', '/me/ticket')
  ok('first scan checks in', (await step('scan 1', 'vol', 'POST', '/checkin', { qrToken: t.token })).already === false)
  ok('second scan says already', (await step('scan 2', 'vol', 'POST', '/checkin', { qrToken: t.token })).already === true)
  ok('no errors in the browser', errors.length === 0, errors.join('; '))
} catch (e) { ok('run finished', false, e.message) } finally {
  await browser.close()
  // The table was empty at the start, so everything in it now is from this run.
  for (const i of aws('dynamodb', 'scan', '--table-name', table, '--projection-expression', 'PK,SK').Items) aws('dynamodb', 'delete-item', '--table-name', table, '--key', JSON.stringify(i))
  for (const u of Object.values(users)) {
    const sub = u.tokens && JSON.parse(Buffer.from(u.tokens.idToken.split('.')[1], 'base64url')).sub
    if (sub) for (const f of ['ppt', 'receipts']) execFileSync('aws', ['s3', 'rm', `s3://${files}/${f}/${sub}/`, '--recursive', '--region', 'ap-south-1'], { env })
    aws('cognito-idp', 'admin-delete-user', '--user-pool-id', out.UserPoolId, '--username', u.email)
  }
  ok('cleaned up', aws('dynamodb', 'scan', '--table-name', table, '--select', 'COUNT').Count === 0)
}
console.log(bad ? `\n${bad} FAILED` : '\nall passed'); process.exit(bad ? 1 : 0)
