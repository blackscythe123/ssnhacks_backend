import { Fragment, useEffect, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import { Anchor, Button, Checkbox, Group, NativeSelect, Progress, Stack, Text, TextInput } from '@mantine/core'
import { IconArrowRight, IconPlus, IconPrinter, IconRefresh } from '@tabler/icons-react'
import { api, uploadPdf, type Me, type Member, type ProblemStatement } from '../api'
import { useUnsaved } from '../router'
import { useSession } from '../session'
import { Choice, Confirm, ErrorNote, FileField, LinkButton, Loading, Note, OpenPdf, PageHead, Panel, Status, Tag, fmtDate, useAction, useLoad, useNow } from '../ui'

type StepState = 'done' | 'now' | 'stop' | ''
function steps(me: Me): { label: string; detail: string; state: StepState }[] {
  const t = me.team, s = me.submission, r1 = t?.round1Result, r2 = t?.round2
  const paid = r2 === 'pending_verification' || r2 === 'receipt_needed' || r2 === 'confirmed'
  return [
    { label: 'Team', detail: t ? t.name : 'Not registered', state: t ? 'done' : 'now' },
    { label: 'Submission', detail: s ? `Saved ${fmtDate(s.updatedAt)}` : 'Not submitted', state: s ? 'done' : t ? 'now' : '' },
    { label: 'Round 1 result', detail: r1 === 'selected' ? 'Selected' : r1 === 'not_selected' ? 'Not selected' : 'Judging', state: r1 === 'selected' ? 'done' : r1 === 'not_selected' ? 'stop' : s ? 'now' : '' },
    { label: 'Problem statement', detail: r2 === 'held' ? 'Slot held' : paid ? 'Booked' : 'Not picked', state: paid ? 'done' : r1 === 'selected' ? 'now' : '' },
    { label: 'Payment check', detail: r2 === 'confirmed' ? 'Verified' : r2 === 'pending_verification' ? 'Being checked' : r2 === 'receipt_needed' ? 'New receipt needed' : r2 === 'rejected' ? 'Rejected' : 'Not yet', state: r2 === 'confirmed' ? 'done' : r2 === 'rejected' ? 'stop' : r2 === 'pending_verification' || r2 === 'receipt_needed' ? 'now' : '' },
    { label: 'Check-in', detail: t?.checkedInAt ? fmtDate(t.checkedInAt) : 'On event day', state: t?.checkedInAt ? 'done' : r2 === 'confirmed' ? 'now' : '' },
  ]
}

/** A second payment is hard to get back, so every place that offers a new slot says this. */
const AlreadyPaid = () => <Text mt={6}><b>Already paid? Do not pay again.</b> Tick "I have already paid" below and send your payment ID and receipt.</Text>

function NextStep({ me }: { me: Me }) {
  const t = me.team, r2 = t?.round2
  const step = (kind: 'good' | 'wait' | 'bad' | undefined, text: string, action?: [string, string]) => (
    <Note kind={kind}><Stack gap="sm" align="flex-start"><Text>{text}</Text>{action && <LinkButton href={action[1]} rightSection={<IconArrowRight size={18} />}>{action[0]}</LinkButton>}</Stack></Note>
  )
  if (!t) return me.settings.round1Open ? step(undefined, "Start by registering your team. Only the team lead does this, so if yours already has, you're done. Reviewers and volunteers: ask the organisers to turn on your access.", ['Register your team', '#/team']) : step('bad', 'Registration has closed.')
  if (!me.submission) return me.settings.round1Open
    ? step(undefined, 'Submit your round 1 project: a video, your GitHub repo and a short PPT.', ['Submit your project', '#/submit'])
    : step('bad', 'Round 1 closed before your team submitted.')
  if (t.round1Result === 'pending') return step('wait', 'Your project is with the judges. Results come by email and show up here.')
  if (t.round1Result === 'not_selected') return step('bad', 'Your team was not selected for round 2. Thank you for building with us.')
  if (r2 === 'confirmed') return step('good', "You're in. Show your QR ticket at the venue.", ['Open your ticket', '#/ticket'])
  if (r2 === 'pending_verification') return step('wait', 'Your payment is being checked by a volunteer. Your slot stays reserved meanwhile.')
  if (r2 === 'receipt_needed') return step('wait', `We need a new receipt: ${me.hold?.receiptRequest}. Your slot is safe and you do not need to pay again.`, ['Send a new receipt', '#/round2'])
  if (r2 === 'rejected') return step('bad', `Your payment could not be verified: ${t.rejectionReason}. If you have paid, do not pay again. Send your payment ID and receipt once more.`, ['Go to round 2', '#/round2'])
  if (r2 === 'released') return step('wait', 'You do not have a slot right now. If you have already paid, do not pay again. Send your payment ID and receipt instead.', ['Go to round 2', '#/round2'])
  if (r2 === 'held') return step('wait', 'You have a slot on hold. Finish paying before the timer runs out.', ['Finish paying', '#/round2'])
  return me.settings.round2Open
    ? step('good', "You're through to round 2! Pick your problem statement and pay the fee.", ['Pick a problem statement', '#/round2'])
    : step('good', "You're through to round 2! Slot booking opens soon. We'll email you.")
}

export function Overview() {
  const { me } = useSession()
  if (!me) return <Loading />
  return (
    <>
      <PageHead title={me.team ? me.team.name : 'Welcome'}>
        {me.settings.round1Deadline && me.settings.round1Open ? `Round 1 closes ${fmtDate(me.settings.round1Deadline)}.` : 'Your progress through SSN Hacks.'}
      </PageHead>
      <Stack>
        <NextStep me={me} />
        <Panel aria-label="Your progress">
          <ol className="journey">
            {steps(me).map((s) => <li key={s.label} className={s.state} aria-current={s.state === 'now' ? 'step' : undefined}><b>{s.label}</b>{s.detail}</li>)}
          </ol>
        </Panel>
        {me.team && (
          <Panel title="Your team">
            <dl className="facts">{me.team.members.map((m, i) => <Fragment key={i}><dt>{i === 0 ? 'Team lead' : `Member ${i + 1}`}</dt><dd>{m.name}, {m.email}</dd></Fragment>)}</dl>
            <Group gap="lg"><Status value={me.team.round1Result} />{me.settings.round1Open && <Anchor href="#/team">Edit team</Anchor>}{me.submission && me.settings.round1Open && <Anchor href="#/submit">Edit submission</Anchor>}</Group>
          </Panel>
        )}
      </Stack>
    </>
  )
}

const emptyMember = (): Member => ({ name: '', email: '', phone: '', college: '', year: '' })

export function TeamPage() {
  const { me, refreshMe } = useSession()
  const [touched, setTouched] = useState(false)
  useUnsaved(touched)
  const [name, setName] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!me) return
    setName(me.team?.name ?? '')
    setMembers(me.team?.members ?? [{ ...emptyMember(), email: me.user.email }])
  }, [me?.team?.teamId])
  if (!me) return <Loading />
  const edited = () => { setSaved(false); setTouched(true) }
  const locked = !me.settings.round1Open
  const max = me.settings.maxTeamSize
  const set = (i: number, k: keyof Member, v: string) => setMembers((m) => m.map((x, j) => (j === i ? { ...x, [k]: v } : x)))

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const ok = await run(() => api(me!.team ? 'PATCH' : 'POST', me!.team ? '/teams/me' : '/teams', { name, members }))
    if (ok) { await refreshMe(); setSaved(true); setTouched(false) }
  }

  return (
    <>
      <PageHead title={me.team ? 'Your team' : 'Register your team'}>
        {locked ? 'Team details are locked now that round 1 has closed.' : `Up to ${max} members. The first member is the team lead and gets all emails.`}
      </PageHead>
      <Stack component="form" onSubmit={save} onChange={edited}>
        <Panel><TextInput label="Team name" required maxLength={60} value={name} disabled={locked} onChange={(e) => setName(e.target.value)} /></Panel>
        {members.map((m, i) => (
          <Panel key={i} aria-label={`Member ${i + 1}`} title={<Group justify="space-between">{i === 0 ? 'Team lead' : `Member ${i + 1}`}
            {i > 0 && !locked && <Button size="compact-sm" variant="subtle" color="coral" onClick={() => { edited(); setMembers((x) => x.filter((_, j) => j !== i)) }}>Remove</Button>}</Group>}>
            <div className="fields">
              <TextInput label="Full name" required maxLength={80} value={m.name} disabled={locked} onChange={(e) => set(i, 'name', e.target.value)} />
              <TextInput label="Email" required type="email" value={m.email} disabled={locked} onChange={(e) => set(i, 'email', e.target.value)} />
              <TextInput label="Phone" description="10 digits, or with +91" required inputMode="tel" pattern="\+?[0-9 ]{10,15}" value={m.phone} disabled={locked} onChange={(e) => set(i, 'phone', e.target.value)} />
              <TextInput label="College" required maxLength={120} value={m.college} disabled={locked} onChange={(e) => set(i, 'college', e.target.value)} />
              <NativeSelect label="Year of study" required value={m.year} disabled={locked} onChange={(e) => set(i, 'year', e.target.value)}>
                <option value="">Choose</option>{['1', '2', '3', '4', '5', 'PG'].map((y) => <option key={y} value={y}>{y === 'PG' ? 'Postgraduate' : `Year ${y}`}</option>)}
              </NativeSelect>
            </div>
          </Panel>
        ))}
        <ErrorNote error={error} />
        {saved && <Note kind="good">Team saved. Next: <Anchor href="#/submit">submit your project</Anchor>.</Note>}
        {!locked && (
          <Group>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : me.team ? 'Save team' : 'Register team'}</Button>
            {members.length < max && <Button variant="default" leftSection={<IconPlus size={18} />} onClick={() => { edited(); setMembers((x) => [...x, { ...emptyMember(), college: x[0]?.college ?? '' }]) }}>Add a member</Button>}
          </Group>
        )}
      </Stack>
    </>
  )
}

export function SubmitPage() {
  const { me, refreshMe } = useSession()
  const ps = useLoad(() => api<ProblemStatement[]>('GET', '/problem-statements'))
  const current = useLoad(() => (me?.submission ? api('GET', '/submissions/me') : Promise.resolve(null)), [me?.submission?.updatedAt])
  const [form, setForm] = useState({ problemStatementId: '', videoUrl: '', repoUrl: '', deployedUrl: '' })
  const [touched, setTouched] = useState(false)
  useUnsaved(touched)
  const [file, setFile] = useState<File | null>(null)
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    const s = me?.submission
    if (s) setForm({ problemStatementId: s.problemStatementId, videoUrl: s.videoUrl, repoUrl: s.repoUrl, deployedUrl: s.deployedUrl ?? '' })
  }, [me?.submission?.updatedAt])
  if (!me) return <Loading />
  if (!me.team) return <><PageHead title="Submit your project" /><Note>Register your team first. <Anchor href="#/team">Register your team</Anchor></Note></>
  const locked = !me.settings.round1Open

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const ok = await run(async () => {
      const pptKey = file ? await uploadPdf('/submissions/ppt-upload-url', file) : me!.submission?.pptKey
      if (!pptKey) throw new Error('Add your PPT as a PDF')
      return api('PUT', '/submissions/me', { ...form, pptKey })
    })
    if (ok) { setFile(null); await refreshMe(); setSaved(true); setTouched(false) }
  }
  const f = (k: keyof typeof form) => ({ value: form[k], disabled: locked, onChange: (e: { target: { value: string } }) => setForm((x) => ({ ...x, [k]: e.target.value })) })

  return (
    <>
      <PageHead title="Submit your project">
        {locked ? 'Round 1 is closed. This is what your team submitted.' : `You can change your submission until ${me.settings.round1Deadline ? fmtDate(me.settings.round1Deadline) : 'round 1 closes'}. The latest version is judged.`}
      </PageHead>
      <Stack component="form" onSubmit={save} onChange={() => { setSaved(false); setTouched(true) }} onDrop={() => { setSaved(false); setTouched(true) }}>
        <Panel title="Problem statement">
          {ps.loading ? <Loading /> : <ErrorNote error={ps.error} />}
          <Stack gap="xs" role="radiogroup" aria-label="Problem statement">
            {ps.data?.map((p) => (
              <Choice key={p.psId} name="ps" required value={p.psId} title={p.title} detail={p.brief} tag={<Tag>{p.domain}</Tag>} disabled={locked}
                checked={form.problemStatementId === p.psId} onPick={() => setForm((x) => ({ ...x, problemStatementId: p.psId }))} />
            ))}
          </Stack>
          {ps.data?.length === 0 && <Text c="dimmed">Problem statements are not published yet. Check back soon.</Text>}
        </Panel>
        <Panel title="Your work">
          <TextInput label="Demo video" description="A YouTube link (unlisted is fine) or a Google Drive link anyone can view. Up to 3 minutes is ideal." type="url" required placeholder="https://youtu.be/…" {...f('videoUrl')} />
          <TextInput label="GitHub repository" description="Public, or add the judges as collaborators." type="url" required placeholder="https://github.com/your-team/project" {...f('repoUrl')} />
          <TextInput label="Live link (optional)" description="If your project is deployed, judges can try it." type="url" placeholder="https://…" {...f('deployedUrl')} />
          <FileField label="Presentation (PDF, up to 10 MB)" hint={me.submission ? 'Choose a file only if you want to replace the current one.' : 'Export your slides as PDF.'} file={file} onFile={setFile} disabled={locked} />
          {current.data?.pptUrl && <OpenPdf link={async () => (await api<{ pptUrl: string }>('GET', '/submissions/me')).pptUrl}>View the PPT you submitted</OpenPdf>}
        </Panel>
        <ErrorNote error={error} />
        {saved && <Note kind="good">Submission saved. You can update it until round 1 closes.</Note>}
        {!locked && <Group><Button type="submit" disabled={busy}>{busy ? 'Saving…' : me.submission ? 'Update submission' : 'Submit project'}</Button></Group>}
      </Stack>
    </>
  )
}

export function Round2Page() {
  const { me, refreshMe } = useSession()
  const list = useLoad(() => api<ProblemStatement[]>('GET', '/round2/problem-statements'), [me?.team?.round2])
  const [pick, setPick] = useState('')
  const [paymentId, setPaymentId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const { busy, error, run, setError } = useAction()
  const [leaving, setLeaving] = useState(false)
  const [hasPaid, setHasPaid] = useState(false)
  useEffect(() => { if (me?.hold?.state === 'receipt_needed') setPaymentId(me.hold.paymentId ?? '') }, [me?.hold?.state])
  const now = useNow() + (me?.skew ?? 0) // the server's clock, not the phone's
  const expired = me?.hold?.state === 'held' && me.hold.closesAt <= now
  useEffect(() => {
    // Timer ran out on screen: the server releases the slot, so keep asking until it shows.
    if (!expired) return
    const t = setInterval(() => { void refreshMe(); void list.reload() }, 3000)
    return () => clearInterval(t)
  }, [expired])
  if (!me) return <Loading />
  const team = me.team
  if (team?.round1Result !== 'selected') return <><PageHead title="Round 2" /><Note>Round 2 is for the teams selected in round 1.</Note></>
  const hold = me.hold
  const inTime = hold?.state === 'held' && hold.expiresAt > now
  const closed = hold?.state === 'held' && hold.closesAt <= now
  // First the time to pay, then a few more minutes for a team that has paid to send its receipt.
  const left = hold?.state === 'held' ? Math.max(0, (inTime ? hold.expiresAt : hold.closesAt) - now) : 0
  const mm = String(Math.floor(left / 60000)).padStart(2, '0'), ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')
  const title = (id?: string) => list.data?.find((p) => p.psId === id)?.title ?? id


  if (team.round2 === 'confirmed') return <><PageHead title="Round 2" /><Note kind="good">Your slot for <b>{title(team.round2Ps)}</b> is confirmed. <Anchor href="#/ticket">Open your ticket</Anchor></Note></>
  if (team.round2 === 'pending_verification') return <><PageHead title="Round 2" /><Note kind="wait">You booked <b>{title(team.round2Ps)}</b>. A volunteer is checking payment {hold?.paymentId}. You'll get an email when it's done.</Note></>

  /** Uploads the receipt, then sends it with the payment ID. */
  const send = (method: string, path: string, extra: object = {}) => run(async () => {
    if (!file) throw new Error('Add the payment receipt PDF')
    const receiptKey = await uploadPdf('/round2/receipt-upload-url', file)
    return api(method, path, { ...extra, paymentId, receiptKey })
  })
  const paymentFields = (
    <>
      <TextInput label="Payment ID" description="It's on your receipt, e.g. pay_N1x2Ab3Cd4Ef5G" required value={paymentId} onChange={(e) => setPaymentId(e.target.value)} />
      <FileField label="Receipt (PDF)" hint="The PDF receipt from the payment email. Screenshots are flagged for a manual check." file={file} onFile={setFile} required />
    </>
  )

  if (hold?.state === 'receipt_needed') {
    return (
      <>
        <PageHead title="Send a new receipt">Your slot for <b>{title(hold.psId)}</b> is safe. You do not need to pay again.</PageHead>
        <Stack>
          <Note kind="wait">A volunteer asked for a new receipt: {hold.receiptRequest}</Note>
          <Panel>
            <Stack component="form" onSubmit={async (e) => { e.preventDefault(); if (await send('POST', '/round2/receipt')) { setFile(null); await refreshMe() } }}>
              {paymentFields}
              <ErrorNote error={error} />
              <Group><Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send new receipt'}</Button></Group>
            </Stack>
          </Panel>
        </Stack>
      </>
    )
  }

  if (hold?.state === 'held') {
    return (
      <>
        <PageHead title={inTime ? 'Pay to keep your slot' : 'Time to pay is over'}>{inTime
          ? <>You're holding a slot for <b>{title(hold.psId)}</b>. Pay and confirm before the timer ends, or the slot goes back to the pool.</>
          : <>If you have paid for <b>{title(hold.psId)}</b>, send your payment ID and receipt now. If you have not paid, do not pay: the slot is about to go back to the pool.</>}</PageHead>
        <Stack>
          <Panel>
            <p className={`big-clock ${left < 120000 || !inTime ? 'low' : ''}`} aria-live="off">{mm}:{ss}</p>
            <Progress value={(left / (inTime ? me.settings.holdMinutes * 60000 : hold.closesAt - hold.expiresAt)) * 100} color={left < 120000 || !inTime ? 'coral' : 'gold'} aria-label="Time left on your hold" />
            <Text c="dimmed">{closed ? 'Your hold has ended. Checking your slot…' : inTime ? 'Time left to pay' : 'Time left to send a receipt you already have'}</Text>
          </Panel>
          {inTime && <Panel title="1. Pay the fee">
            <Text><b>Already paid in an earlier try? Do not pay again.</b> Go to step 2 and enter that payment ID and receipt.</Text>
            <Text>Pay {me.settings.feeAmount != null ? <b>₹{me.settings.feeAmount}</b> : 'the fee'} using the college payment page. Use the team lead's email so the receipt reaches you.</Text>
            {me.settings.paymentLink ? <Group><LinkButton href={me.settings.paymentLink} target="_blank" rel="noreferrer">Open the payment page</LinkButton></Group> : <Note kind="wait">The payment link has not been set yet. Ask the organisers.</Note>}
          </Panel>}
          <Panel title={inTime ? '2. Confirm your payment' : 'Confirm your payment'}>
            <Stack component="form" onSubmit={async (e) => {
              e.preventDefault()
              const ok = await send('POST', '/round2/confirm', { holdId: hold.holdId })
              if (ok) await refreshMe()
            }}>
              {paymentFields}
              <ErrorNote error={error} />
              <Group>
                <Button type="submit" disabled={busy || closed}>{busy ? 'Confirming…' : 'Confirm payment'}</Button>
                <Button variant="default" disabled={busy} onClick={() => setLeaving(true)}>Give up this slot</Button>
              </Group>
            </Stack>
          </Panel>
        </Stack>
        <Confirm opened={leaving} onClose={() => setLeaving(false)} title="Give up this slot?" action="Give up slot" danger busy={busy} onConfirm={async () => {
          const ok = await run(() => api('DELETE', '/round2/hold'))
          setLeaving(false)
          if (ok) { await refreshMe(); void list.reload() }
        }}>Another team can take it straight away. If you have already paid, do not give it up: confirm your payment instead.</Confirm>
      </>
    )
  }

  const lost = team.round2 === 'released' || team.round2 === 'rejected'
  const canPick = me.settings.round2Open || hasPaid
  return (
    <>
      <PageHead title="Pick your problem statement">
        {me.settings.round2Open ? `Picking holds a slot for ${me.settings.holdMinutes} minutes while you pay. Slots go first come, first served.` : lost ? 'Slot booking is closed. If you have already paid, you can still send your payment below.' : 'Slot booking is not open yet. We will email you when it opens.'}
      </PageHead>
      <Stack component="form" onSubmit={async (e) => {
        e.preventDefault()
        const ok = hasPaid ? await send('POST', '/round2/late', { problemStatementId: pick }) : await run(() => api('POST', '/round2/hold', { problemStatementId: pick }))
        if (ok) { setHasPaid(false); await refreshMe() }
        else void list.reload()
      }}>
        {team.round2 === 'rejected' && <Note kind="bad">Your last payment was rejected: {team.rejectionReason}. You can book again.<AlreadyPaid /></Note>}
        {team.round2 === 'released' && <Note kind="wait">Your last hold ended without a confirmed payment. Pick again if slots are left.<AlreadyPaid /></Note>}
        {lost && <Checkbox size="md" label="I have already paid" checked={hasPaid} onChange={(e) => { setError(null); setHasPaid(e.target.checked) }} />}
        <Panel>
          {list.loading && !list.data ? <Loading /> : <ErrorNote error={list.error} />}
          <Stack gap="xs" role="radiogroup" aria-label="Problem statement">
            {list.data?.map((p) => {
              const full = (p.slotsLeft ?? 0) === 0
              return <Choice key={p.psId} name="ps2" value={p.psId} title={p.title} detail={p.domain} tag={<Tag kind={full ? 'bad' : 'good'}>{full ? 'Full' : `${p.slotsLeft} left`}</Tag>}
                disabled={full || !canPick} checked={pick === p.psId} onPick={() => setPick(p.psId)} />
            })}
          </Stack>
        </Panel>
        {hasPaid && <Panel title="Your payment"><Text c="dimmed">Pick a problem statement with a slot left, then send these. If every slot is full, contact the organisers.</Text>{paymentFields}</Panel>}
        <ErrorNote error={error} />
        <Group>
          <Button type="submit" disabled={!pick || busy || !canPick}>{hasPaid ? (busy ? 'Sending…' : 'Send payment for this slot') : busy ? 'Holding…' : 'Hold this slot and pay'}</Button>
          <Button variant="default" leftSection={<IconRefresh size={18} />} onClick={() => { void refreshMe(); void list.reload() }}>Refresh slots</Button>
        </Group>
      </Stack>
    </>
  )
}

export function TicketPage() {
  const t = useLoad(() => api<{ teamName: string; token: string }>('GET', '/me/ticket'))
  const [img, setImg] = useState('')
  useEffect(() => { if (t.data) QRCode.toDataURL(t.data.token, { margin: 1, width: 560, errorCorrectionLevel: 'M' }).then(setImg) }, [t.data])
  return (
    <>
      <PageHead title="Your ticket" actions={t.data && <Button variant="default" leftSection={<IconPrinter size={18} />} onClick={() => print()}>Print ticket</Button>}>Show this QR code at the venue entrance. One scan checks in your whole team.</PageHead>
      {t.loading ? <Loading /> : t.error ? <Note kind="wait">{t.error}</Note> : (
        // Stays white in both themes, so scanners can read it.
        <div className="ticket">
          <Text size="xl" fw={700}>{t.data!.teamName}</Text>
          {img && <img src={img} alt={`Check-in QR code for ${t.data!.teamName}`} />}
          <Text>SSN Hacks, 9–10 January 2027</Text>
        </div>
      )}
    </>
  )
}
