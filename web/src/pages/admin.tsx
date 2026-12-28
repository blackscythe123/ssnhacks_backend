import { useEffect, useState } from 'react'
import { Anchor, Button, Checkbox, Drawer, Group, Modal, SegmentedControl, Select, Stack, Table, Text, Textarea, TextInput, Title } from '@mantine/core'
import { IconDownload, IconPlus, IconRefresh, IconSearch } from '@tabler/icons-react'
import { api, downloadTeamsCsv, type ProblemStatement, type Team } from '../api'
import { useUnsaved } from '../router'
import { Confirm, ErrorNote, Loading, Note, PageHead, Panel, Status, Tag, fmtDate, useAction, useLoad } from '../ui'

type TeamRow = Team & { submitted: boolean; problemStatementId: string | null; reviews: number; paymentId: string | null; createdAt: string }
const FILTERS: Record<string, [string, (r: TeamRow) => boolean]> = {
  all: ['Registered', () => true],
  waiting: ['Not submitted', (r) => !r.submitted],
  submitted: ['Submitted', (r) => r.submitted],
  selected: ['Selected', (r) => r.round1Result === 'selected'],
  confirmed: ['Confirmed', (r) => r.round2 === 'confirmed'],
  in: ['Checked in', (r) => !!r.checkedInAt],
}

export function AdminTeams() {
  const t = useLoad(() => api<TeamRow[]>('GET', '/admin/teams'))
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState<TeamRow | null>(null)
  const csv = useAction()
  const all = t.data ?? []
  const rows = all.filter((r) => FILTERS[filter]![1](r) && `${r.name} ${r.leaderEmail} ${r.members.map((m) => m.name).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))
  const options = Object.entries(FILTERS).map(([value, [label, f]]) => ({ value, label: `${label} ${all.filter(f).length}` }))
  return (
    <>
      <PageHead title="Teams" actions={<Button variant="default" leftSection={<IconDownload size={18} />} loading={csv.busy} onClick={() => void csv.run(downloadTeamsCsv)}>Download CSV</Button>}>
        Everyone who registered. Open a team to see its members and contact details.
      </PageHead>
      <Stack>
        <ErrorNote error={csv.error} />
        {t.loading ? <Loading /> : <ErrorNote error={t.error} />}
        {t.data && (
          <>
            <SegmentedControl visibleFrom="md" fullWidth aria-label="Which teams to show" value={filter} onChange={setFilter} data={options} />
            <Select hiddenFrom="md" aria-label="Which teams to show" allowDeselect={false} value={filter} onChange={(v) => setFilter(v ?? 'all')} data={options} />
            <TextInput maw={420} leftSection={<IconSearch size={18} />} placeholder="Search by team, lead email or member" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search teams" />
            <Panel>
              {rows.length === 0 ? <Text c="dimmed">{all.length ? 'No team matches.' : 'No teams have registered yet.'}</Text> : (
                <Table.ScrollContainer minWidth={820} type="native">
                  <Table highlightOnHover verticalSpacing="sm">
                    <Table.Thead><Table.Tr><Table.Th>Team</Table.Th><Table.Th>Lead</Table.Th><Table.Th>Size</Table.Th><Table.Th>Submitted</Table.Th><Table.Th>Reviews</Table.Th><Table.Th>Round 1</Table.Th><Table.Th>Round 2</Table.Th></Table.Tr></Table.Thead>
                    <Table.Tbody>{rows.map((r) => (
                      <Table.Tr key={r.teamId} style={{ cursor: 'pointer' }} onClick={() => setOpen(r)}>
                        <Table.Td><Anchor component="button" ta="left" fw={500}>{r.name}</Anchor></Table.Td><Table.Td>{r.leaderEmail}</Table.Td><Table.Td>{r.members.length}</Table.Td>
                        <Table.Td>{r.submitted ? <Tag kind="good">{r.problemStatementId}</Tag> : <Tag>No</Tag>}</Table.Td>
                        <Table.Td>{r.reviews}</Table.Td><Table.Td><Status value={r.round1Result} /></Table.Td><Table.Td><Status value={r.round2} /></Table.Td>
                      </Table.Tr>
                    ))}</Table.Tbody>
                  </Table>
                </Table.ScrollContainer>
              )}
            </Panel>
          </>
        )}
      </Stack>
      <Drawer opened={!!open} onClose={() => setOpen(null)} position="right" size="md" title={<Text span fw={700} size="xl">{open?.name}</Text>} closeButtonProps={{ 'aria-label': 'Close' }}>
        {open && (
          <Stack>
            <dl className="facts">
              <dt>Registered</dt><dd>{fmtDate(open.createdAt)}</dd>
              <dt>Submitted</dt><dd>{open.submitted ? open.problemStatementId : 'Not yet'}</dd>
              <dt>Round 1</dt><dd><Status value={open.round1Result} /></dd>
              <dt>Round 2</dt><dd><Status value={open.round2} /></dd>
              {open.rejectionReason && <><dt>Reason</dt><dd>{open.rejectionReason}</dd></>}
              {open.paymentId && <><dt>Payment ID</dt><dd>{open.paymentId}</dd></>}
              <dt>Checked in</dt><dd>{open.checkedInAt ? fmtDate(open.checkedInAt) : 'No'}</dd>
            </dl>
            {open.members.map((m, i) => (
              <Panel key={i}>
                <div>
                  <Title order={3} size="h4">{m.name} {i === 0 && <Tag>Lead</Tag>}</Title>
                  <Text><Anchor href={`mailto:${m.email}`}>{m.email}</Anchor></Text>
                  <Text><Anchor href={`tel:${m.phone.replace(/\s/g, '')}`}>{m.phone}</Anchor></Text>
                  <Text c="dimmed">{m.college}, {m.year === 'PG' ? 'postgraduate' : `year ${m.year}`}</Text>
                </div>
              </Panel>
            ))}
          </Stack>
        )}
      </Drawer>
    </>
  )
}

const blankPs = { psId: '', title: '', domain: '', brief: '', capacity: '5' }
export function AdminProblems() {
  const list = useLoad(() => api<ProblemStatement[]>('GET', '/problem-statements'))
  const [form, setForm] = useState(blankPs)
  const [open, setOpen] = useState<'new' | 'edit' | null>(null)
  const { busy, error, run, setError } = useAction()
  const f = (k: keyof typeof blankPs) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm((x) => ({ ...x, [k]: e.target.value })) })
  const show = (mode: 'new' | 'edit', values: typeof blankPs) => { setError(null); setForm(values); setOpen(mode) }
  return (
    <>
      <PageHead title="Problem statements" actions={<Button leftSection={<IconPlus size={18} />} onClick={() => show('new', blankPs)}>New problem statement</Button>}>
        Round 2 slots set how many selected teams can book each one.
      </PageHead>
      {list.loading && !list.data ? <Loading /> : <ErrorNote error={list.error} />}
      {list.data?.length === 0 && <Note>No problem statements yet. Teams cannot submit until you add one.</Note>}
      {!!list.data?.length && (
        <Panel>
          <Table.ScrollContainer minWidth={620} type="native">
            <Table verticalSpacing="sm">
              <Table.Thead><Table.Tr><Table.Th>ID</Table.Th><Table.Th>Title</Table.Th><Table.Th>Domain</Table.Th><Table.Th>Round 2 slots</Table.Th><Table.Th><span className="small">Change</span></Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>{list.data.map((p) => (
                <Table.Tr key={p.psId}><Table.Td>{p.psId}</Table.Td><Table.Td>{p.title}</Table.Td><Table.Td>{p.domain}</Table.Td><Table.Td>{p.taken} of {p.capacity} taken</Table.Td>
                  <Table.Td><Anchor component="button" aria-label={`Edit ${p.psId}`} onClick={() => show('edit', { psId: p.psId, title: p.title, domain: p.domain, brief: p.brief, capacity: String(p.capacity) })}>Edit</Anchor></Table.Td></Table.Tr>
              ))}</Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Panel>
      )}
      <Modal opened={!!open} onClose={() => setOpen(null)} closeOnClickOutside={false} size="lg" title={open === 'edit' ? `Edit ${form.psId}` : 'New problem statement'} closeButtonProps={{ 'aria-label': 'Close' }}>
        <Stack component="form" onSubmit={async (e) => {
          e.preventDefault()
          if (await run(() => api('PUT', '/admin/problem-statements', { ...form, capacity: Number(form.capacity) }))) { setOpen(null); void list.reload() }
        }}>
          <div className="fields">
            <TextInput label="ID" description="Short and permanent, e.g. AI-03" required pattern="[A-Za-z0-9\-]{1,40}" disabled={open === 'edit'} {...f('psId')} />
            <TextInput label="Domain" required maxLength={60} {...f('domain')} />
            <TextInput label="Round 2 slots" type="number" required min={0} max={1000} {...f('capacity')} />
          </div>
          <TextInput label="Title" required maxLength={160} {...f('title')} />
          <Textarea label="Brief" maxLength={4000} minRows={4} {...f('brief')} />
          <ErrorNote error={error} />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setOpen(null)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : open === 'edit' ? 'Save changes' : 'Add problem statement'}</Button>
          </Group>
        </Stack>
      </Modal>
    </>
  )
}

interface Ranked { rank: number; teamId: string; teamName: string; normalized: number; rawMean: number; reviews: number; round1Result: string }
export function AdminJudging() {
  const results = useLoad(() => api<Ranked[]>('GET', '/admin/results'))
  const reviewers = useLoad(() => api<{ sub: string; email: string }[]>('GET', '/admin/reviewers'))
  const [count, setCount] = useState('30')
  const [notify, setNotify] = useState(true)
  const teams = useLoad(() => api<TeamRow[]>('GET', '/admin/teams'))
  const settings = useLoad(() => api<Settings>('GET', '/admin/settings'))
  const [confirming, setConfirming] = useState<'assign' | 'publish' | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const { busy, error, run } = useAction()
  const ranked = results.data?.length ?? 0
  const n = Number(count) || 0
  const signedIn = reviewers.data?.length ?? 0
  const submitted = teams.data?.filter((t) => t.submitted) ?? []
  const unscored = submitted.filter((t) => !t.reviews).length
  const partly = submitted.filter((t) => t.reviews && t.reviews < (settings.data?.reviewersPerTeam ?? 1)).length
  const selectedNow = teams.data?.filter((t) => t.round1Result === 'selected').length ?? 0
  const published = !!teams.data?.some((t) => t.round1Result !== 'pending')
  const changing = results.data?.filter((r) => r.round1Result !== (r.rank <= n ? 'selected' : 'not_selected')).length ?? 0
  const top = new Set(results.data?.filter((r) => r.rank <= n).map((r) => r.teamId))
  const losing = teams.data?.filter((t) => ['held', 'pending_verification', 'receipt_needed', 'confirmed'].includes(t.round2) && !top.has(t.teamId)) ?? []
  // Start from what is already published, so pressing the button again does not quietly change it.
  useEffect(() => { if (selectedNow) setCount(String(selectedNow)) }, [selectedNow])
  const askPublish = async () => { await Promise.all([results.reload(), teams.reload()]); setConfirming('publish') }
  return (
    <>
      <PageHead title="Judging and results">Scores are normalised per judge, so a strict judge and a generous judge count equally.</PageHead>
      <Stack>
        <ErrorNote error={error} />
        {msg && <Note kind="good">{msg}</Note>}
        <Panel title="1. Assign submissions">
          <Text c="dimmed">{reviewers.error ?? (reviewers.data ? `${reviewers.data.length} reviewer${reviewers.data.length === 1 ? '' : 's'} have signed in: ${reviewers.data.map((r) => r.email).join(', ') || 'none yet'}.` : 'Loading reviewers…')} A reviewer shows up here once their account has reviewer access (set in AWS) and they have signed in. Only submissions not yet assigned are handed out.</Text>
          <Group><Button disabled={busy || !signedIn} onClick={async () => { await reviewers.reload(); setConfirming('assign') }}>Assign submissions</Button></Group>
        </Panel>
        <Panel title="2. Select teams for round 2">
          <Group align="flex-end">
            <TextInput label="How many teams" type="number" min={1} max={500} w={150} value={count} onChange={(e) => setCount(e.target.value)} />
            <Checkbox pb={11} label="Email every scored team its result" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          </Group>
          <Group><Button disabled={busy || !ranked || n < 1} onClick={() => void askPublish()}>Select top {count}</Button></Group>
          <Text c="dimmed">The line in the ranking below shows where the cut falls.</Text>
        </Panel>
        <Panel title={<Group justify="space-between">Ranking<Button size="sm" variant="default" leftSection={<IconRefresh size={16} />} onClick={() => void results.reload()}>Refresh</Button></Group>}>
          {results.loading && !results.data ? <Loading /> : <ErrorNote error={results.error} />}
          {results.data?.length === 0 && <Text c="dimmed">No scores yet.</Text>}
          {!!results.data?.length && (
            <Table.ScrollContainer minWidth={620} type="native" tabIndex={0} role="region" aria-label="Ranking table">
              <Table className="nums" verticalSpacing="sm">
                <Table.Thead><Table.Tr><Table.Th>Rank</Table.Th><Table.Th>Team</Table.Th><Table.Th>Normalised</Table.Th><Table.Th>Raw average</Table.Th><Table.Th>Reviews</Table.Th><Table.Th>Result</Table.Th></Table.Tr></Table.Thead>
                <Table.Tbody>{results.data.map((r) => (
                  <Table.Tr key={r.teamId} className={r.rank === n && n < ranked ? 'cut' : undefined}><Table.Td>{r.rank}</Table.Td><Table.Td>{r.teamName}</Table.Td><Table.Td>{r.normalized.toFixed(2)}</Table.Td><Table.Td>{r.rawMean.toFixed(1)}</Table.Td><Table.Td>{r.reviews}</Table.Td><Table.Td><Status value={r.round1Result} /></Table.Td></Table.Tr>
                ))}</Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </Panel>
      </Stack>
      <Confirm opened={confirming === 'assign'} onClose={() => setConfirming(null)} title="Assign submissions now?" action="Assign them" busy={busy}
        onConfirm={async () => {
          const r = await run(() => api('POST', '/admin/review/assign', {}))
          setConfirming(null)
          if (r) setMsg(`Assigned ${r.assignedTeams} submissions, ${r.perTeam} reviewers each.`)
        }}>
        {signedIn === 1 ? 'Only 1 reviewer has' : `${signedIn} reviewers have`} signed in. Every submission not yet assigned is shared between them. Anyone who signs in later gets none of these, and it cannot be undone.
      </Confirm>
      <Confirm opened={confirming === 'publish'} onClose={() => setConfirming(null)} title={published ? 'Publish the results again?' : 'Publish round 1 results?'} action={notify ? 'Publish and email teams' : 'Publish results'} busy={busy}
        blocked={!teams.data || !!teams.error || !!results.error || losing.length > 0}
        onConfirm={async () => {
          const r = await run(() => api('POST', '/admin/results/select', { count: n, notify }))
          setConfirming(null)
          if (r) { setMsg(`${r.selected} teams selected, ${r.notSelected} not selected.${notify ? ' Emails queued.' : ''}`); void results.reload(); void teams.reload() }
        }}>
        <Stack gap="sm">
          <ErrorNote error={teams.error ?? results.error} />
          {losing.length > 0 && <Note kind="bad">This would drop teams that already have a round 2 slot: {losing.map((t) => t.name).join(', ')}. Choose a higher number.</Note>}
          {published && <Note kind="wait">Results are already published, with {selectedNow} selected. This changes the result of {changing} team{changing === 1 ? '' : 's'}.</Note>}
          {unscored > 0 && <Note kind="wait">{unscored} submitted team{unscored === 1 ? ' has' : 's have'} no score. They get no result and no email.</Note>}
          {partly > 0 && <Note kind="wait">{partly} team{partly === 1 ? ' is' : 's are'} still missing a review.</Note>}
          <Text>{Math.min(n, ranked)} of {ranked} scored teams will be marked as selected, and the rest as not selected. {notify ? 'Every scored team gets an email, and emails cannot be taken back.' : 'No emails will be sent, but teams see the result on their dashboard.'}</Text>
        </Stack>
      </Confirm>
    </>
  )
}

interface Settings { round1Open: boolean; round1Deadline: string | null; round2Open: boolean; holdMinutes: number; feeAmount: number | null; paymentLink: string; reviewersPerTeam: number; maxTeamSize: number; criteria: { id: string; label: string; max: number }[] }
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
export function AdminSettings() {
  const s = useLoad(() => api<Settings>('GET', '/admin/settings'))
  const [form, setForm] = useState<Settings | null>(null)
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)
  const [base, setBase] = useState<Settings | null>(null) // what the server has
  const [opening, setOpening] = useState(false)
  useUnsaved(!!form && form !== base)
  useEffect(() => { if (s.data) { setForm(s.data); setBase(s.data) } }, [s.data])
  if (!form) return s.error ? <ErrorNote error={s.error} /> : <Loading />
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { setSaved(false); setForm({ ...form, [k]: v }) }
  const save = async () => { if (await run(() => api('PUT', '/admin/settings', form))) { setBase(form); setSaved(true) } }
  const noPayment = form.feeAmount == null || (form.feeAmount > 0 && !form.paymentLink)
  const num = (k: 'maxTeamSize' | 'reviewersPerTeam' | 'holdMinutes') => ({ type: 'number', required: true, value: form[k] || '', onChange: (e: { target: { value: string } }) => set(k, Number(e.target.value)) })
  return (
    <>
      <PageHead title="Event settings">Changes apply to everyone as soon as you save.</PageHead>
      <Stack component="form" onSubmit={(e) => { e.preventDefault(); if (form.round2Open && !base?.round2Open) setOpening(true); else void save() }}>
        <Panel title="Round 1">
          <Checkbox size="md" label="Registration and submissions open" checked={form.round1Open} onChange={(e) => set('round1Open', e.target.checked)} />
          <div className="fields">
            <TextInput label="Submission deadline" description="Leave empty for no deadline" type="datetime-local" value={toLocal(form.round1Deadline)} onChange={(e) => set('round1Deadline', e.target.value ? new Date(e.target.value).toISOString() : null)} />
            <TextInput label="Max team size" min={1} max={10} {...num('maxTeamSize')} />
            <TextInput label="Reviewers per submission" min={1} max={10} {...num('reviewersPerTeam')} />
          </div>
        </Panel>
        <Panel title="Round 2">
          <Checkbox size="md" label="Slot booking open" description="Opening this also freezes judges' scores." checked={form.round2Open} onChange={(e) => set('round2Open', e.target.checked)} />
          <div className="fields">
            <TextInput label="Hold time (minutes)" description="How long a team has to pay after picking" min={1} max={120} {...num('holdMinutes')} />
            <TextInput label="Fee (₹)" type="number" min={0} value={form.feeAmount ?? ''} onChange={(e) => set('feeAmount', e.target.value === '' ? null : Number(e.target.value))} />
          </div>
          <TextInput label="Payment link" description="The college Razorpay page" type="url" value={form.paymentLink} onChange={(e) => set('paymentLink', e.target.value)} />
        </Panel>
        <Panel title="Scoring criteria">
          <Text c="dimmed">Change these before judging starts. Scores already given keep their old criteria.</Text>
          {form.criteria.map((c, i) => (
            <Group key={c.id} wrap="nowrap">
              <TextInput flex={1} aria-label={`Criterion ${i + 1}`} required maxLength={80} value={c.label} onChange={(e) => set('criteria', form.criteria.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <TextInput w={100} aria-label={`Most points for criterion ${i + 1}`} type="number" required min={1} max={100} value={c.max || ''} onChange={(e) => set('criteria', form.criteria.map((x, j) => (j === i ? { ...x, max: Number(e.target.value) } : x)))} />
            </Group>
          ))}
        </Panel>
        <ErrorNote error={error} />
        {saved && <Note kind="good">Settings saved.</Note>}
        <Group><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button></Group>
      </Stack>
      <Confirm opened={opening} onClose={() => setOpening(false)} title="Open slot booking?" action="Open slot booking" busy={busy} blocked={noPayment}
        onConfirm={async () => { await save(); setOpening(false) }}>
        <Stack gap="sm">
          {noPayment && <Note kind="bad">Set the fee and the payment link first. Teams start paying as soon as this opens.</Note>}
          <Text>Selected teams can book straight away, first come, first served. Judges can no longer change their scores.</Text>
        </Stack>
      </Confirm>
    </>
  )
}
