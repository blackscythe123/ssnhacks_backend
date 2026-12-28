import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Anchor, AppShell, Burger, Button, Group, Menu, NavLink, Stack, Text } from '@mantine/core'
import { IconAdjustments, IconClipboardCheck, IconFileText, IconHome, IconListCheck, IconLogout, IconQrcode, IconReceipt, IconSend, IconTicket, IconTrophy, IconUserCircle, IconUsers } from '@tabler/icons-react'
import { go, useRoute } from './router'
import { hasRole, useSession } from './session'
import { Login } from './pages/Login'
import { Overview, Round2Page, SubmitPage, TeamPage, TicketPage } from './pages/participant'
import { AdminJudging, AdminProblems, AdminSettings, AdminTeams } from './pages/admin'
import { ReviewList, ReviewScore } from './pages/review'
import { CheckinPage, VerifyQueue, VerifyTeam } from './pages/volunteer'
import { ErrorNote, Loading, Note, ThemeToggle } from './ui'

interface Link { path: string; label: string; icon: ComponentType<{ size?: number }> }

export function App() {
  const route = useRoute()
  const { session, me, signOut, error } = useSession()
  const [menu, setMenu] = useState(false)
  useEffect(() => setMenu(false), [route])

  useEffect(() => { if (!session && route !== '/login') go('/login') }, [session, route])
  useEffect(() => {
    if (!me || route !== '/') return
    const r = me.user.roles
    if (!r.includes('participant')) go(r.includes('admin') ? '/admin/teams' : r.includes('reviewer') ? '/review' : '/verify')
  }, [me, route])
  useEffect(() => { document.title = `${titleFor(route)} · SSN Hacks` }, [route])

  if (route === '/login' || !session) return <Login />
  if (!me) return <main className="login">{error ? (
    <Stack>
      <ErrorNote error={error} />
      <Button onClick={() => location.reload()}>Try again</Button>
      <Anchor component="button" onClick={signOut}>Sign out</Anchor>
    </Stack>
  ) : <Loading what="Loading your account" />}</main>

  const groups: [string, Link[]][] = []
  if (me.user.roles.includes('participant')) groups.push(['Your team', [
    { path: '/', label: 'Overview', icon: IconHome }, { path: '/team', label: 'Team', icon: IconUsers }, { path: '/submit', label: 'Round 1 submission', icon: IconSend },
    ...(me.team?.round1Result === 'selected' ? [{ path: '/round2', label: 'Round 2', icon: IconListCheck }] : []),
    ...(me.team?.round2 === 'confirmed' ? [{ path: '/ticket', label: 'Ticket', icon: IconTicket }] : []),
  ]])
  if (hasRole(me, 'reviewer')) groups.push(['Judging', [{ path: '/review', label: 'Submissions to score', icon: IconClipboardCheck }]])
  if (hasRole(me, 'volunteer')) groups.push(['Volunteers', [{ path: '/verify', label: 'Payments to check', icon: IconReceipt }, { path: '/checkin', label: 'Check-in', icon: IconQrcode }]])
  if (hasRole(me, 'admin')) groups.push(['Organisers', [
    { path: '/admin/teams', label: 'Teams', icon: IconUsers }, { path: '/admin/problems', label: 'Problem statements', icon: IconFileText },
    { path: '/admin/judging', label: 'Judging and results', icon: IconTrophy }, { path: '/admin/settings', label: 'Settings', icon: IconAdjustments },
  ]])

  const active = (p: string) => (p === '/' ? route === '/' : route === p || route.startsWith(`${p}/`))
  return (
    <AppShell header={{ height: 60 }} navbar={{ width: 248, breakpoint: 'sm', collapsed: { mobile: !menu } }} padding={{ base: 'md', md: 'xl' }}>
      <AppShell.Header px="md" bg="var(--panel)">
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger hiddenFrom="sm" size="sm" opened={menu} onClick={() => setMenu(!menu)} aria-label={menu ? 'Close menu' : 'Open menu'} />
            <a className="brand" href="#/">SSN Hacks <span>dashboard</span></a>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <ThemeToggle />
            <Menu position="bottom-end" withinPortal>
              <Menu.Target><Button variant="default" size="sm" px="xs" aria-label="Your account"><IconUserCircle size={20} /></Button></Menu.Target>
              <Menu.Dropdown>
                <Text size="sm" px="sm" pt={6}>{me.user.email}</Text>
                <Text size="sm" c="dimmed" px="sm" pb={6}>{me.user.roles.join(', ')}</Text>
                <Menu.Item leftSection={<IconLogout size={16} />} onClick={signOut}>Sign out</Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="sm" aria-label="Main" bg="var(--panel)" style={{ overflowY: 'auto' }}>
        {groups.map(([g, links]) => (
          <div key={g}>
            {groups.length > 1 && <p className="nav-group">{g}</p>}
            {links.map((l) => <NavLink key={l.path} href={`#${l.path}`} label={l.label} leftSection={<l.icon size={19} />} active={active(l.path)} aria-current={active(l.path) ? 'page' : undefined} onClick={() => setMenu(false)} />)}
          </div>
        ))}
      </AppShell.Navbar>
      <AppShell.Main><div className="page">{page(route, me.user.roles)}</div></AppShell.Main>
    </AppShell>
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
    case '/review': return !is('reviewer') ? deny : b ? <ReviewScore key={b} teamId={b} /> : <ReviewList />
    case '/verify': return !is('volunteer') ? deny : b ? <VerifyTeam key={b} teamId={b} /> : <VerifyQueue />
    case '/checkin': return is('volunteer') ? <CheckinPage /> : deny
    case '/admin': {
      if (!is('admin') || !roles.includes('admin')) return deny
      return b === 'problems' ? <AdminProblems /> : b === 'judging' ? <AdminJudging /> : b === 'settings' ? <AdminSettings /> : <AdminTeams />
    }
    default: return <Note>That page does not exist. <Anchor href="#/">Go to the overview</Anchor></Note>
  }
}
