import { useEffect, type ReactNode } from 'react'
import { go, useRoute } from './router'
import { hasRole, useSession } from './session'
import { Login } from './pages/Login'
import { Overview, Round2Page, SubmitPage, TeamPage, TicketPage } from './pages/participant'
import { AdminJudging, AdminProblems, AdminSettings, AdminTeams, CheckinPage, ReviewList, ReviewScore, VerifyQueue, VerifyTeam } from './pages/staff'
import { ErrorNote, Loading, Note } from './ui'

interface Link { path: string; label: string }

export function App() {
  const route = useRoute()
  const { session, me, signOut, error } = useSession()

  useEffect(() => { if (!session && route !== '/login') go('/login') }, [session, route])
  useEffect(() => {
    if (!me || route !== '/') return
    const r = me.user.roles
    if (!r.includes('participant')) go(r.includes('admin') ? '/admin/teams' : r.includes('reviewer') ? '/review' : '/verify')
  }, [me, route])
  useEffect(() => { document.title = `${titleFor(route)} · SSN Hacks` }, [route])

  if (route === '/login' || !session) return <Login />
  if (!me) return <main className="center-page">{error ? (
    <div className="stack">
      <ErrorNote error={`Could not load your account: ${error}`} />
      <button className="btn" onClick={() => location.reload()}>Try again</button>
      <button className="linkish" onClick={signOut}>Sign out</button>
    </div>
  ) : <Loading />}</main>

  const groups: [string, Link[]][] = []
  if (me.user.roles.includes('participant')) groups.push(['Your team', [
    { path: '/', label: 'Overview' }, { path: '/team', label: 'Team' }, { path: '/submit', label: 'Round 1 submission' },
    ...(me.team?.round1Result === 'selected' ? [{ path: '/round2', label: 'Round 2' }] : []),
    ...(me.team?.round2 === 'confirmed' ? [{ path: '/ticket', label: 'Ticket' }] : []),
  ]])
  if (hasRole(me, 'reviewer')) groups.push(['Judging', [{ path: '/review', label: 'Submissions to score' }]])
  if (hasRole(me, 'volunteer')) groups.push(['Volunteers', [{ path: '/verify', label: 'Payments to check' }, { path: '/checkin', label: 'Check-in' }]])
  if (hasRole(me, 'admin')) groups.push(['Organisers', [
    { path: '/admin/teams', label: 'Teams' }, { path: '/admin/problems', label: 'Problem statements' },
    { path: '/admin/judging', label: 'Judging and results' }, { path: '/admin/settings', label: 'Settings' },
  ]])

  const active = (p: string) => (p === '/' ? route === '/' : route === p || route.startsWith(`${p}/`))
  return (
    <div className="shell">
      <aside className="rail">
        <a className="brand" href="#/">SSN Hacks <span>dashboard</span></a>
        <nav className="nav" aria-label="Main">
          {groups.map(([g, links]) => (
            <div key={g} style={{ display: 'contents' }}>
              {groups.length > 1 && <p className="nav-group">{g}</p>}
              {links.map((l) => <a key={l.path} href={`#${l.path}`} aria-current={active(l.path) ? 'page' : undefined}>{l.label}</a>)}
            </div>
          ))}
        </nav>
        <div className="rail-foot">
          <span className="who">{me.user.email}</span>
          <button className="linkish" onClick={signOut}>Sign out</button>
        </div>
      </aside>
      <main className="main">{page(route, me.user.roles)}</main>
    </div>
  )
}

function titleFor(route: string) {
  const map: Record<string, string> = { '/': 'Overview', '/team': 'Team', '/submit': 'Round 1 submission', '/round2': 'Round 2', '/ticket': 'Ticket', '/review': 'Judging', '/verify': 'Payments', '/checkin': 'Check-in', '/login': 'Sign in' }
  return map[route] ?? (route.startsWith('/admin') ? 'Organisers' : 'Dashboard')
}

function page(route: string, roles: string[]): ReactNode {
  const is = (r: string) => roles.includes(r) || roles.includes('admin')
  const deny = <Note kind="bad">This page is not part of your role.</Note>
  const [, a, b] = route.split('/')
  switch (`/${a ?? ''}`) {
    case '/': return is('participant') ? <Overview /> : deny
    case '/team': return <TeamPage />
    case '/submit': return <SubmitPage />
    case '/round2': return <Round2Page />
    case '/ticket': return <TicketPage />
    case '/review': return !is('reviewer') ? deny : b ? <ReviewScore teamId={b} /> : <ReviewList />
    case '/verify': return !is('volunteer') ? deny : b ? <VerifyTeam teamId={b} /> : <VerifyQueue />
    case '/checkin': return is('volunteer') ? <CheckinPage /> : deny
    case '/admin': {
      if (!is('admin') || !roles.includes('admin')) return deny
      return b === 'problems' ? <AdminProblems /> : b === 'judging' ? <AdminJudging /> : b === 'settings' ? <AdminSettings /> : <AdminTeams />
    }
    default: return <Note>That page does not exist. <a href="#/">Go to the overview</a></Note>
  }
}
