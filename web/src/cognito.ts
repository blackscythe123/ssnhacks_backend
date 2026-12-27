import { COGNITO } from './env'

// Email and password sign-in, straight against the Cognito API (no SDK).
// An email goes out only to confirm a new account or to reset a password.
const MESSAGES: Record<string, string> = {
  NotAuthorizedException: 'Email or password is not right.',
  UserNotFoundException: 'No account uses this email. Create one first.',
  UsernameExistsException: 'This email already has an account. Sign in, or reset your password.',
  InvalidPasswordException: 'Use a password of at least 10 characters.',
  CodeMismatchException: 'That code is not right. Check it, or send a new one.',
  ExpiredCodeException: 'That code has expired. Send a new one.',
  CodeDeliveryFailureException: 'We could not send the email. Check the address and try again.',
  LimitExceededException: 'Too many tries. Wait a few minutes, then try again.',
  TooManyRequestsException: 'Too many tries. Wait a few minutes, then try again.',
  TooManyFailedAttemptsException: 'Too many tries. Wait a few minutes, then try again.',
}
const FALLBACK = 'Something went wrong with sign-in. Try again in a minute.'
export const errorType = (e: unknown) => (e as { type?: string } | null)?.type

async function call<T>(target: string, body: object): Promise<T> {
  let res: Response
  try {
    res = await fetch(`https://cognito-idp.${COGNITO.region}.amazonaws.com/`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `AWSCognitoIdentityProviderService.${target}` },
      body: JSON.stringify({ ClientId: COGNITO.clientId, ...body }),
    })
  } catch { throw new Error('Could not connect. Check your internet and try again.') }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const type = String(json.__type ?? '').split('#').pop()!
    console.warn('Cognito', target, type) // people see our wording, never the raw AWS text
    const locked = /attempts exceeded/i.test(json.message ?? '')
    throw Object.assign(new Error(locked ? MESSAGES.LimitExceededException : MESSAGES[type] ?? FALLBACK), { type })
  }
  return json as T
}

export interface Tokens { idToken: string; refreshToken: string; expiresAt: number }
interface AuthResult { AuthenticationResult?: { IdToken: string; RefreshToken?: string; ExpiresIn: number } }
const tokens = (r: AuthResult, refresh = ''): Tokens => {
  const a = r.AuthenticationResult
  if (!a) throw new Error(FALLBACK)
  return { idToken: a.IdToken, refreshToken: a.RefreshToken ?? refresh, expiresAt: Date.now() + a.ExpiresIn * 1000 }
}

const resendConfirmation = (email: string) => call('ResendConfirmationCode', { Username: email })

/** Returns 'unconfirmed' (and emails a fresh code) for someone who never finished signing up. */
export async function signInWithPassword(email: string, password: string): Promise<Tokens | 'unconfirmed'> {
  try {
    return tokens(await call<AuthResult>('InitiateAuth', { AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: email, PASSWORD: password } }))
  } catch (e) {
    if (errorType(e) !== 'UserNotConfirmedException') throw e
    await resendConfirmation(email)
    return 'unconfirmed'
  }
}

export const createAccount = (email: string, password: string) =>
  call('SignUp', { Username: email, Password: password, UserAttributes: [{ Name: 'email', Value: email }] })

export async function confirmAccount(email: string, code: string) {
  try { await call('ConfirmSignUp', { Username: email, ConfirmationCode: code }) } catch (e) {
    if (errorType(e) !== 'NotAuthorizedException') throw e // already confirmed, e.g. in another tab
  }
}
export const resendCode = resendConfirmation

/** Emails a reset code. An account that was never confirmed has to be confirmed first. */
export async function startReset(email: string): Promise<'reset' | 'unconfirmed'> {
  try { await call('ForgotPassword', { Username: email }); return 'reset' } catch (e) {
    if (errorType(e) !== 'InvalidParameterException' && errorType(e) !== 'UserNotConfirmedException') throw e
    await resendConfirmation(email)
    return 'unconfirmed'
  }
}
export const finishReset = (email: string, code: string, password: string) =>
  call('ConfirmForgotPassword', { Username: email, ConfirmationCode: code, Password: password })

export async function refresh(t: Tokens): Promise<Tokens> {
  return tokens(await call<AuthResult>('InitiateAuth', { AuthFlow: 'REFRESH_TOKEN_AUTH', AuthParameters: { REFRESH_TOKEN: t.refreshToken } }), t.refreshToken)
}
