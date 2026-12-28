import { expect, test, type Page } from '@playwright/test'

// Email and password sign-in, with Cognito and the API faked at the network edge.
const SITE = 'http://localhost:5175'
type Reply = { status?: number; body: object }
const err = (type: string, message = `raw aws text ${type}`): Reply => ({ status: 400, body: { __type: type, message } })
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const TOKENS = { AuthenticationResult: { IdToken: 'id', RefreshToken: 'r', ExpiresIn: 3600 } }
const EMAIL = 'zz@example.com'

async function cognito(page: Page, answer: (target: string, body: any) => Reply) {
  const calls: string[] = []
  await page.route('https://cognito-idp.*.amazonaws.com/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS })
    const target = r.request().headers()['x-amz-target']!.split('.')[1]!
    calls.push(target)
    const a = answer(target, r.request().postDataJSON())
    await r.fulfill({ status: a.status ?? 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(a.body) })
  })
  await page.route('http://localhost:3001/me', (r) => r.request().method() === 'OPTIONS'
    ? r.fulfill({ status: 200, headers: CORS })
    : r.fulfill({ headers: CORS, json: { user: { sub: 's', email: EMAIL, roles: ['participant'] }, team: null, submission: null, hold: null, settings: { round1Open: true, round1Deadline: null, round2Open: false, holdMinutes: 10, feeAmount: null, paymentLink: '', maxTeamSize: 4 } } }))
  return calls
}
async function signIn(page: Page, password = 'long enough pw') {
  await page.goto(SITE)
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
const inside = (page: Page) => expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
const EMAILS = ['SignUp', 'ResendConfirmationCode', 'ForgotPassword']

test('signing_in_again_sends_no_email', async ({ page }) => {
  const calls = await cognito(page, () => ({ body: TOKENS }))
  await signIn(page)
  await inside(page)
  expect(calls).toEqual(['InitiateAuth'])
})

test('a_new_account_gets_exactly_one_email', async ({ page }) => {
  const calls = await cognito(page, (t) => ({ body: t === 'InitiateAuth' ? TOKENS : {} }))
  await page.goto(SITE)
  await page.getByRole('button', { name: 'New here? Create an account' }).click()
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password', { exact: true }).fill('long enough pw')
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByLabel('Code').fill('123456')
  await page.getByRole('button', { name: 'Confirm email' }).click()
  await inside(page)
  expect(calls.filter((c) => EMAILS.includes(c))).toEqual(['SignUp'])
})

test('sign_in_never_shows_raw_aws_errors', async ({ page }) => {
  let reply = err('InvalidParameterException', "1 validation error detected: Value at 'password' failed to satisfy constraint")
  await cognito(page, () => reply)
  await signIn(page)
  await expect(page.getByRole('alert')).toContainText('Something went wrong')
  reply = err('NotAuthorizedException')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('Email or password is not right')
  await expect(page.getByText(/validation error|constraint|raw aws/)).toHaveCount(0)
})

test('someone_who_left_before_entering_the_first_code_can_still_sign_in', async ({ page }) => {
  let confirmed = false
  const calls = await cognito(page, (t) => {
    if (t === 'InitiateAuth') return confirmed ? { body: TOKENS } : err('UserNotConfirmedException')
    if (t === 'ConfirmSignUp') confirmed = true
    return { body: {} }
  })
  await signIn(page)
  await page.getByLabel('Code').fill('123456')
  await page.getByRole('button', { name: 'Confirm email' }).click()
  await inside(page)
  expect(calls).toContain('ResendConfirmationCode')
})

test('someone_who_never_confirmed_and_forgot_the_password_can_still_get_in', async ({ page }) => {
  let confirmed = false
  await cognito(page, (t) => {
    if (t === 'InitiateAuth') return { body: TOKENS }
    if (t === 'ForgotPassword' && !confirmed) return err('InvalidParameterException')
    if (t === 'ConfirmSignUp') confirmed = true
    return { body: {} }
  })
  await page.goto(SITE)
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByRole('button', { name: 'Email me a reset code' }).click()
  await page.getByLabel('Code').fill('123456')
  await page.getByRole('button', { name: 'Confirm email' }).click()
  await expect(page.getByText(/one more code/i)).toBeVisible()
  await page.getByLabel('Code').fill('654321')
  await page.getByLabel('New password', { exact: true }).fill('another long pw')
  await page.getByRole('button', { name: 'Save password and sign in' }).click()
  await inside(page)
})

test('a_new_code_can_be_sent_from_the_code_screen', async ({ page }) => {
  await cognito(page, (t) => t === 'InitiateAuth' ? err('UserNotConfirmedException') : t === 'ConfirmSignUp' ? err('CodeMismatchException') : { body: {} })
  await signIn(page)
  await page.getByLabel('Code').fill('000000')
  await page.getByRole('button', { name: 'Confirm email' }).click()
  await expect(page.getByRole('alert')).toContainText('code is not right')
  await page.getByRole('button', { name: 'Send a new code' }).click()
  await expect(page.getByText(/new code is on its way/i)).toBeVisible()
})

test('an_expired_login_goes_back_to_sign_in', async ({ page }) => {
  await cognito(page, () => err('NotAuthorizedException', 'Refresh Token has expired'))
  await page.addInitScript((email) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('ssnhacks.session', JSON.stringify({ mode: 'cognito', email, tokens: { idToken: 'x', refreshToken: 'x', expiresAt: 0 } }))
  }, EMAIL)
  await page.goto(SITE)
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
})

test('the_password_can_be_shown_and_hidden', async ({ page }) => {
  await page.goto(SITE)
  const box = page.getByLabel('Password', { exact: true })
  await box.fill('long enough pw')
  await expect(box).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(box).toHaveAttribute('type', 'text')
  await expect(box).toHaveValue('long enough pw')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await expect(box).toHaveAttribute('type', 'password')
})

test('the_theme_follows_the_device_until_someone_picks_one', async ({ page }) => {
  const theme = () => page.evaluate(() => document.documentElement.dataset.mantineColorScheme)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(SITE)
  await expect.poll(theme).toBe('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(theme).toBe('dark')
  await page.getByRole('button', { name: 'Switch to light theme' }).click()
  await expect.poll(theme).toBe('light')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible()
  expect(await theme()).toBe('light')
})

test('an_address_with_a_dot_at_the_end_goes_to_the_normal_address', async ({ page }) => {
  // Browsers treat "site.in." as a different site from "site.in", so the API refuses it.
  await cognito(page, () => ({ body: TOKENS }))
  await page.route('http://localhost.:5175/**', async (r) => {
    await r.fulfill({ response: await r.fetch({ url: r.request().url().replace('localhost.:', 'localhost:') }) })
  })
  await page.goto('http://localhost.:5175/?a=1#/login')
  await expect(page).toHaveURL(`${SITE}/?a=1#/login`)
  await signIn(page)
  await inside(page)
})

test('a_lost_connection_is_explained_in_plain_words', async ({ page }) => {
  await cognito(page, () => ({ body: TOKENS }))
  await page.route('http://localhost:3001/me', (r) => r.abort('connectionreset'))
  await signIn(page)
  await expect(page.getByRole('alert')).toContainText('Could not reach the server')
  await expect(page.getByText('Failed to fetch')).toHaveCount(0)
})
