import { COGNITO } from './env'

// Passwordless sign-in with an emailed code, straight against the Cognito API
// (no SDK). Needs a user pool on the Essentials plan with USER_AUTH + EMAIL_OTP
// enabled for this public app client.
async function call<T>(target: string, body: object): Promise<T> {
  const res = await fetch(`https://cognito-idp.${COGNITO.region}.amazonaws.com/`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': `AWSCognitoIdentityProviderService.${target}` },
    body: JSON.stringify(body),
  })
  const json = await res.json()
  if (!res.ok) {
    const type = String(json.__type ?? '').split('#').pop()
    throw Object.assign(new Error(json.message ?? type ?? 'Sign-in failed'), { type })
  }
  return json as T
}

export interface Tokens { idToken: string; refreshToken: string; expiresAt: number }
interface AuthResult { AuthenticationResult?: { IdToken: string; RefreshToken?: string; ExpiresIn: number }; Session?: string; ChallengeName?: string }
const tokens = (r: AuthResult, refresh?: string): Tokens => ({
  idToken: r.AuthenticationResult!.IdToken,
  refreshToken: r.AuthenticationResult!.RefreshToken ?? refresh ?? '',
  expiresAt: Date.now() + r.AuthenticationResult!.ExpiresIn * 1000,
})

/** Step 1: email a code. New emails are signed up first. Returns what step 2 needs. */
export async function sendCode(email: string): Promise<{ session: string; kind: 'signin' | 'signup' }> {
  try {
    const r = await call<AuthResult>('InitiateAuth', { ClientId: COGNITO.clientId, AuthFlow: 'USER_AUTH', AuthParameters: { USERNAME: email, PREFERRED_CHALLENGE: 'EMAIL_OTP' } })
    return { session: r.Session ?? '', kind: 'signin' }
  } catch (e) {
    if ((e as { type?: string }).type !== 'UserNotFoundException') throw e
    const r = await call<{ Session?: string }>('SignUp', { ClientId: COGNITO.clientId, Username: email, UserAttributes: [{ Name: 'email', Value: email }] })
    return { session: r.Session ?? '', kind: 'signup' }
  }
}

/** Step 2: trade the emailed code for tokens. */
export async function verifyCode(email: string, code: string, step: { session: string; kind: 'signin' | 'signup' }): Promise<Tokens> {
  if (step.kind === 'signup') {
    const c = await call<{ Session?: string }>('ConfirmSignUp', { ClientId: COGNITO.clientId, Username: email, ConfirmationCode: code, Session: step.session })
    const r = await call<AuthResult>('InitiateAuth', { ClientId: COGNITO.clientId, AuthFlow: 'USER_AUTH', AuthParameters: { USERNAME: email }, Session: c.Session })
    return tokens(r)
  }
  const r = await call<AuthResult>('RespondToAuthChallenge', {
    ClientId: COGNITO.clientId, ChallengeName: 'EMAIL_OTP', Session: step.session,
    ChallengeResponses: { USERNAME: email, EMAIL_OTP_CODE: code },
  })
  return tokens(r)
}

export async function refresh(t: Tokens): Promise<Tokens> {
  const r = await call<AuthResult>('InitiateAuth', { ClientId: COGNITO.clientId, AuthFlow: 'REFRESH_TOKEN_AUTH', AuthParameters: { REFRESH_TOKEN: t.refreshToken } })
  return tokens(r, t.refreshToken)
}
