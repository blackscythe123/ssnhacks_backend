import { useState, type FormEvent } from 'react'
import { Anchor, Button, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core'
import type { Role } from '../api'
import { confirmAccount, createAccount, finishReset, resendCode, signInWithPassword, startReset } from '../cognito'
import { DEV_LOGIN } from '../env'
import { go } from '../router'
import { useSession } from '../session'
import { ErrorNote, Note, Panel, ThemeToggle, useAction } from '../ui'

const DEV_PEOPLE: { label: string; sub: string; roles: Role[] }[] = [
  { label: 'Participant (team lead)', sub: 'dev-participant', roles: ['participant'] },
  { label: 'Second participant', sub: 'dev-participant-2', roles: ['participant'] },
  { label: 'Reviewer', sub: 'dev-reviewer', roles: ['reviewer'] },
  { label: 'Second reviewer', sub: 'dev-reviewer-2', roles: ['reviewer'] },
  { label: 'Volunteer', sub: 'dev-volunteer', roles: ['volunteer'] },
  { label: 'Admin', sub: 'dev-admin', roles: ['admin'] },
]

type Mode = 'signin' | 'signup' | 'confirm' | 'forgot' | 'reset'
const TITLE: Record<Mode, string> = { signin: 'Sign in', signup: 'Create account', confirm: 'Confirm your email', forgot: 'Reset password', reset: 'Set a new password' }
const ACTION: Record<Mode, [string, string]> = {
  signin: ['Sign in', 'Signing in…'], signup: ['Create account', 'Creating…'], confirm: ['Confirm email', 'Checking…'],
  forgot: ['Email me a reset code', 'Sending…'], reset: ['Save password and sign in', 'Saving…'],
}

export function Login() {
  const { signIn } = useSession()
  const [mode, setMode] = useState<Mode>('signin')
  const [emailInput, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [resetting, setResetting] = useState(false) // confirming an unfinished account on the way to a reset
  const { busy, error, run, setError } = useAction()
  const email = emailInput.trim().toLowerCase()

  const done = () => go('/')
  const show = (m: Mode, message = '') => { setMode(m); setCode(''); setShowPassword(false); setNote(message); setError(null) }

  async function enter() {
    const t = await signInWithPassword(email, password)
    if (t === 'unconfirmed') { setResetting(false); return show('confirm', 'Your email is not confirmed yet, so we sent a new code.') }
    signIn({ mode: 'cognito', email, tokens: t })
    done()
  }
  async function askReset() {
    const next = await startReset(email)
    setPassword('')
    if (next === 'reset') return show('reset')
    setResetting(true)
    show('confirm', 'This account was never confirmed. Enter the code we sent, then you can set a password.')
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      if (mode === 'signin') return enter()
      if (mode === 'signup') { await createAccount(email, password); setResetting(false); return show('confirm') }
      if (mode === 'forgot') return askReset()
      if (mode === 'reset') { await finishReset(email, code.trim(), password); return enter() }
      await confirmAccount(email, code.trim())
      if (!resetting) return enter()
      await askReset()
      setNote('Email confirmed. We sent one more code for the new password.')
    })
  }
  const again = () => run(async () => {
    setNote('')
    if (mode === 'reset') await startReset(email); else await resendCode(email)
    setNote('A new code is on its way.')
  })

  const needsCode = mode === 'confirm' || mode === 'reset'
  const newPassword = mode === 'signup' || mode === 'reset'
  const link = (label: string, onClick: () => void) => <Anchor component="button" type="button" disabled={busy} ta="left" onClick={onClick}>{label}</Anchor>
  return (
    <main className="login">
      <div className="login-top"><p className="brand">SSN Hacks <span>dashboard</span></p><ThemeToggle /></div>
      <Panel>
        <Title order={1} size="h2">{DEV_LOGIN ? 'Sign in' : TITLE[mode]}</Title>
        {DEV_LOGIN ? (
          <>
            <Text c="dimmed">Local testing: pick who to sign in as. Real sign-in uses an email and password.</Text>
            <Stack gap="xs">
              {DEV_PEOPLE.map((p) => (
                <Button key={p.sub} variant="default" onClick={() => { signIn({ mode: 'dev', sub: p.sub, email: `${p.sub}@ssnhacks.test`, roles: p.roles }); done() }}>
                  {p.label}
                </Button>
              ))}
            </Stack>
          </>
        ) : (
          <Stack component="form" onSubmit={submit}>
            {mode === 'signin' && <Text c="dimmed">Teams, reviewers, volunteers and organisers all sign in here.</Text>}
            {mode === 'signup' && <Text c="dimmed">We'll email you a code once, to confirm the address is yours.</Text>}
            {mode === 'forgot' && <Text c="dimmed">We'll email you a code to set a new password.</Text>}
            {needsCode && <Text c="dimmed">Enter the code we sent to <b>{email}</b>. If it isn't there in a minute, check spam.</Text>}
            {note && <Note>{note}</Note>}
            {!needsCode && <TextInput label="Email" type="email" required autoComplete="username" value={emailInput} onChange={(e) => setEmail(e.target.value)} />}
            {needsCode && <TextInput label="Code" inputMode="numeric" autoComplete="one-time-code" pattern="\s*[0-9]{6,8}\s*" title="The 6-digit code from the email" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />}
            {(mode === 'signin' || newPassword) && (
              <PasswordInput key={mode} label={mode === 'reset' ? 'New password' : 'Password'} required minLength={newPassword ? 10 : undefined}
                description={!newPassword ? undefined : password.length >= 10 ? 'Long enough.' : `At least 10 characters. ${password ? `${10 - password.length} to go.` : ''}`}
                autoComplete={newPassword ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)}
                visible={showPassword} onVisibilityChange={setShowPassword} visibilityToggleFocusable
                visibilityToggleButtonProps={{ 'aria-label': showPassword ? 'Hide password' : 'Show password' }} />
            )}
            <ErrorNote error={error} />
            <Button type="submit" disabled={busy}>{ACTION[mode][busy ? 1 : 0]}</Button>
            {mode === 'signin' && link('New here? Create an account', () => show('signup'))}
            {mode === 'signin' && link('Forgot password?', () => show('forgot'))}
            {needsCode && link('Send a new code', () => void again())}
            {mode !== 'signin' && link('Back to sign in', () => show('signin'))}
          </Stack>
        )}
      </Panel>
    </main>
  )
}
