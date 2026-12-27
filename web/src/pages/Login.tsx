import { useState, type FormEvent } from 'react'
import type { Role } from '../api'
import { sendCode, verifyCode } from '../cognito'
import { DEV_LOGIN } from '../env'
import { go } from '../router'
import { useSession } from '../session'
import { ErrorNote, Field, useAction } from '../ui'

const DEV_PEOPLE: { label: string; sub: string; roles: Role[] }[] = [
  { label: 'Participant (team lead)', sub: 'dev-participant', roles: ['participant'] },
  { label: 'Second participant', sub: 'dev-participant-2', roles: ['participant'] },
  { label: 'Reviewer', sub: 'dev-reviewer', roles: ['reviewer'] },
  { label: 'Second reviewer', sub: 'dev-reviewer-2', roles: ['reviewer'] },
  { label: 'Volunteer', sub: 'dev-volunteer', roles: ['volunteer'] },
  { label: 'Admin', sub: 'dev-admin', roles: ['admin'] },
]

export function Login() {
  const { signIn } = useSession()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<{ session: string; kind: 'signin' | 'signup' } | null>(null)
  const { busy, error, run } = useAction()

  const done = () => go('/')

  async function onEmail(e: FormEvent) {
    e.preventDefault()
    const s = await run(() => sendCode(email.trim().toLowerCase()))
    if (s) setStep(s)
  }
  async function onCode(e: FormEvent) {
    e.preventDefault()
    const tokens = await run(() => verifyCode(email.trim().toLowerCase(), code.trim(), step!))
    if (tokens) { signIn({ mode: 'cognito', email: email.trim().toLowerCase(), tokens }); done() }
  }

  return (
    <main className="center-page">
      <div className="login-card stack">
        <p className="brand">SSN Hacks <span>dashboard</span></p>
        <section className="panel">
          <h1>Sign in</h1>
          {DEV_LOGIN ? (
            <>
              <p className="muted">Local testing: pick who to sign in as. Real sign-in uses an emailed code.</p>
              <div className="stack">
                {DEV_PEOPLE.map((p) => (
                  <button key={p.sub} className="btn quiet" onClick={() => { signIn({ mode: 'dev', sub: p.sub, email: `${p.sub}@ssnhacks.test`, roles: p.roles }); done() }}>
                    {p.label}
                  </button>
                ))}
              </div>
            </>
          ) : !step ? (
            <form className="stack" onSubmit={onEmail}>
              <p className="muted">We'll email you a 6-digit code. No password needed.</p>
              <Field label="Email"><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
              <ErrorNote error={error} />
              <button className="btn" disabled={busy}>{busy ? 'Sending code…' : 'Email me a code'}</button>
            </form>
          ) : (
            <form className="stack" onSubmit={onCode}>
              <p className="muted">Enter the code we sent to <b>{email}</b>. It expires in a few minutes.</p>
              <Field label="Code"><input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
              <ErrorNote error={error} />
              <button className="btn" disabled={busy}>{busy ? 'Checking…' : 'Sign in'}</button>
              <button type="button" className="linkish" onClick={() => { setStep(null); setCode('') }}>Use a different email</button>
            </form>
          )}
        </section>
      </div>
    </main>
  )
}
