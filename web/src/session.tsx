import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { clearUnsaved } from './router'
import { api, loadSession, saveSession, type Me, type Role, type Session } from './api'

interface Ctx { session: Session | null; me: Me | null; refreshMe: () => Promise<void>; signIn: (s: Session) => void; signOut: () => void; error: string | null }
const C = createContext<Ctx | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(loadSession)
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refreshMe = async () => {
    try {
      const m = await api<Me>('GET', '/me')
      if (loadSession()?.email === m.user.email) setMe({ ...m, skew: m.now ? m.now - Date.now() : 0 }) // ignore a late answer for a previous session
      setError(null)
    } catch (e) { setError((e as Error).message) }
  }
  useEffect(() => {
    const out = () => { setMe(null); setSession(null) }
    window.addEventListener('ssnhacks:signed-out', out)
    return () => window.removeEventListener('ssnhacks:signed-out', out)
  }, [])
  useEffect(() => {
    if (!session) return setMe(null)
    void refreshMe()
    // Results, approvals and booking change while a tab sits open, so look again on return.
    const back = () => { if (document.visibilityState === 'visible') void refreshMe() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [session])
  return (
    <C.Provider value={{
      session, me, refreshMe, error,
      // Forget the previous person at once, so nothing acts on their details after a switch.
      signIn: (s) => { setMe(null); setError(null); saveSession(s); setSession(s) },
      signOut: () => { clearUnsaved(); setMe(null); saveSession(null); setSession(null); location.hash = '#/login' },
    }}>{children}</C.Provider>
  )
}

export function useSession() {
  const c = useContext(C)
  if (!c) throw new Error('SessionProvider missing')
  return c
}
export const hasRole = (me: Me | null, r: Role) => !!me && (me.user.roles.includes(r) || me.user.roles.includes('admin'))
