import { useEffect, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import { api, uploadPdf, type Me, type Member, type ProblemStatement } from '../api'
import { go } from '../router'
import { useSession } from '../session'
import { ErrorNote, Field, Loading, Note, PageHead, Status, fmtDate, useAction, useLoad, useNow } from '../ui'

type StepState = 'done' | 'now' | 'stop' | ''
function steps(me: Me): { label: string; detail: string; state: StepState }[] {
  const t = me.team, s = me.submission, r1 = t?.round1Result, r2 = t?.round2
  const paid = r2 === 'pending_verification' || r2 === 'confirmed'
  return [
    { label: 'Team', detail: t ? t.name : 'Not registered', state: t ? 'done' : 'now' },
    { label: 'Submission', detail: s ? `Saved ${fmtDate(s.updatedAt)}` : 'Not submitted', state: s ? 'done' : t ? 'now' : '' },
    { label: 'Round 1 result', detail: r1 === 'selected' ? 'Selected' : r1 === 'not_selected' ? 'Not selected' : 'Judging', state: r1 === 'selected' ? 'done' : r1 === 'not_selected' ? 'stop' : s ? 'now' : '' },
    { label: 'Problem statement', detail: r2 === 'held' ? 'Slot held' : paid ? 'Booked' : 'Not picked', state: paid ? 'done' : r1 === 'selected' ? 'now' : '' },
    { label: 'Payment check', detail: r2 === 'confirmed' ? 'Verified' : r2 === 'pending_verification' ? 'Being checked' : r2 === 'rejected' ? 'Rejected' : 'Not yet', state: r2 === 'confirmed' ? 'done' : r2 === 'rejected' ? 'stop' : r2 === 'pending_verification' ? 'now' : '' },
    { label: 'Check-in', detail: t?.checkedInAt ? fmtDate(t.checkedInAt) : 'On event day', state: t?.checkedInAt ? 'done' : r2 === 'confirmed' ? 'now' : '' },
  ]
}

function NextStep({ me }: { me: Me }) {
  const t = me.team, r2 = t?.round2
  if (!t) return me.settings.round1Open
    ? <Note>Start by registering your team. <a href="#/team">Register your team</a></Note>
    : <Note kind="bad">Registration has closed.</Note>
  if (!me.submission) return me.settings.round1Open
    ? <Note>Submit your round 1 project: a video, your GitHub repo and a short PPT. <a href="#/submit">Submit your project</a></Note>
    : <Note kind="bad">Round 1 closed before your team submitted.</Note>
  if (t.round1Result === 'pending') return <Note kind="wait">Your project is with the judges. Results come by email and show up here.</Note>
  if (t.round1Result === 'not_selected') return <Note kind="bad">Your team was not selected for round 2. Thank you for building with us.</Note>
  if (r2 === 'confirmed') return <Note kind="good">You're in. Show your QR ticket at the venue. <a href="#/ticket">Open your ticket</a></Note>
  if (r2 === 'pending_verification') return <Note kind="wait">Your payment is being checked by a volunteer. Your slot stays reserved meanwhile.</Note>
  if (r2 === 'rejected') return <Note kind="bad">Your payment could not be verified: {t.rejectionReason}. <a href="#/round2">Book a slot again</a></Note>
  if (r2 === 'held') return <Note kind="wait">You have a slot on hold. Finish paying before the timer runs out. <a href="#/round2">Go to round 2</a></Note>
  return me.settings.round2Open
    ? <Note kind="good">You're through to round 2! Pick your problem statement and pay the fee. <a href="#/round2">Pick a problem statement</a></Note>
    : <Note kind="good">You're through to round 2! Slot booking opens soon. We'll email you.</Note>
}

export function Overview() {
  const { me } = useSession()
  if (!me) return <Loading />
  return (
    <>
      <PageHead title={me.team ? me.team.name : 'Welcome'}>
        {me.settings.round1Deadline && me.settings.round1Open ? `Round 1 closes ${fmtDate(me.settings.round1Deadline)}.` : 'Your progress through SSN Hacks.'}
      </PageHead>
      <div className="stack">
        <section className="panel" aria-label="Your progress">
          <ol className="journey">
            {steps(me).map((s) => <li key={s.label} className={s.state} aria-current={s.state === 'now' ? 'step' : undefined}><b>{s.label}</b>{s.detail}</li>)}
          </ol>
        </section>
        <NextStep me={me} />
      </div>
    </>
  )
}

const emptyMember = (): Member => ({ name: '', email: '', phone: '', college: '', year: '' })

export function TeamPage() {
  const { me, refreshMe } = useSession()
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
  const locked = !me.settings.round1Open
  const max = me.settings.maxTeamSize
  const set = (i: number, k: keyof Member, v: string) => setMembers((m) => m.map((x, j) => (j === i ? { ...x, [k]: v } : x)))

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const ok = await run(() => api(me!.team ? 'PATCH' : 'POST', me!.team ? '/teams/me' : '/teams', { name, members }))
    if (ok) { await refreshMe(); setSaved(true) }
  }

  return (
    <>
      <PageHead title={me.team ? 'Your team' : 'Register your team'}>
        {locked ? 'Team details are locked now that round 1 has closed.' : `Up to ${max} members. The first member is the team lead and gets all emails.`}
      </PageHead>
      <form className="stack" onSubmit={save}>
        <section className="panel">
          <Field label="Team name"><input required maxLength={60} value={name} disabled={locked} onChange={(e) => setName(e.target.value)} /></Field>
        </section>
        {members.map((m, i) => (
          <section className="panel" key={i} aria-label={`Member ${i + 1}`}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2>{i === 0 ? 'Team lead' : `Member ${i + 1}`}</h2>
              {i > 0 && !locked && <button type="button" className="linkish" onClick={() => setMembers((x) => x.filter((_, j) => j !== i))}>Remove</button>}
            </div>
            <div className="split">
              <Field label="Full name"><input required maxLength={80} value={m.name} disabled={locked} onChange={(e) => set(i, 'name', e.target.value)} /></Field>
              <Field label="Email"><input required type="email" value={m.email} disabled={locked} onChange={(e) => set(i, 'email', e.target.value)} /></Field>
              <Field label="Phone" hint="10 digits, or with +91"><input required inputMode="tel" pattern="\+?[0-9 ]{10,15}" value={m.phone} disabled={locked} onChange={(e) => set(i, 'phone', e.target.value)} /></Field>
              <Field label="College"><input required maxLength={120} value={m.college} disabled={locked} onChange={(e) => set(i, 'college', e.target.value)} /></Field>
              <Field label="Year of study"><select required value={m.year} disabled={locked} onChange={(e) => set(i, 'year', e.target.value)}>
                <option value="">Choose</option>{['1', '2', '3', '4', '5', 'PG'].map((y) => <option key={y} value={y}>{y === 'PG' ? 'Postgraduate' : `Year ${y}`}</option>)}
              </select></Field>
            </div>
          </section>
        ))}
        {!locked && (
          <div className="row">
            {members.length < max && <button type="button" className="btn quiet" onClick={() => setMembers((x) => [...x, emptyMember()])}>Add a member</button>}
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : me.team ? 'Save team' : 'Register team'}</button>
          </div>
        )}
        <ErrorNote error={error} />
        {saved && <Note kind="good">Team saved. Next: <a href="#/submit">submit your project</a>.</Note>}
      </form>
    </>
  )
}

export function SubmitPage() {
  const { me, refreshMe } = useSession()
  const ps = useLoad(() => api<ProblemStatement[]>('GET', '/problem-statements'))
  const current = useLoad(() => (me?.submission ? api('GET', '/submissions/me') : Promise.resolve(null)), [me?.submission?.updatedAt])
  const [form, setForm] = useState({ problemStatementId: '', videoUrl: '', repoUrl: '', deployedUrl: '' })
  const [file, setFile] = useState<File | null>(null)
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    const s = me?.submission
    if (s) setForm({ problemStatementId: s.problemStatementId, videoUrl: s.videoUrl, repoUrl: s.repoUrl, deployedUrl: s.deployedUrl ?? '' })
  }, [me?.submission?.updatedAt])
  if (!me) return <Loading />
  if (!me.team) return <><PageHead title="Submit your project" /><Note>Register your team first. <a href="#/team">Register your team</a></Note></>
  const locked = !me.settings.round1Open

  async function save(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const ok = await run(async () => {
      const pptKey = file ? await uploadPdf('/submissions/ppt-upload-url', file) : me!.submission?.pptKey
      if (!pptKey) throw new Error('Add your PPT as a PDF')
      return api('PUT', '/submissions/me', { ...form, pptKey })
    })
    if (ok) { setFile(null); await refreshMe(); setSaved(true) }
  }
  const f = (k: keyof typeof form) => ({ value: form[k], disabled: locked, onChange: (e: { target: { value: string } }) => setForm((x) => ({ ...x, [k]: e.target.value })) })

  return (
    <>
      <PageHead title="Submit your project">
        {locked ? 'Round 1 is closed. This is what your team submitted.' : `You can change your submission until ${me.settings.round1Deadline ? fmtDate(me.settings.round1Deadline) : 'round 1 closes'}. The latest version is judged.`}
      </PageHead>
      <form className="stack" onSubmit={save}>
        <section className="panel">
          <h2>Problem statement</h2>
          {ps.loading ? <Loading /> : <ErrorNote error={ps.error} />}
          <div className="ps-list" role="radiogroup">
            {ps.data?.map((p) => (
              <label key={p.psId} className="ps-option">
                <input type="radio" name="ps" required value={p.psId} checked={form.problemStatementId === p.psId} disabled={locked} onChange={() => setForm((x) => ({ ...x, problemStatementId: p.psId }))} />
                <span><b>{p.title}</b><br /><span className="small muted">{p.brief}</span></span>
                <span className="tag">{p.domain}</span>
              </label>
            ))}
            {ps.data?.length === 0 && <p className="muted">Problem statements are not published yet. Check back soon.</p>}
          </div>
        </section>
        <section className="panel">
          <h2>Your work</h2>
          <Field label={<><b>Demo video</b> (required)</>} hint="A YouTube link (unlisted is fine) or a Google Drive link anyone can view. Up to 3 minutes is ideal.">
            <input type="url" required placeholder="https://youtu.be/…" {...f('videoUrl')} />
          </Field>
          <Field label={<><b>GitHub repository</b> (required)</>} hint="Public, or add the judges as collaborators.">
            <input type="url" required placeholder="https://github.com/your-team/project" {...f('repoUrl')} />
          </Field>
          <Field label={<><b>Live link</b> (optional)</>} hint="If your project is deployed, judges can try it.">
            <input type="url" placeholder="https://…" {...f('deployedUrl')} />
          </Field>
          <Field label={<><b>Presentation</b> (required, PDF, up to 10 MB)</>} hint={me.submission ? 'Choose a file only if you want to replace the current one.' : 'Export your slides as PDF.'}>
            <input type="file" accept="application/pdf,.pdf" disabled={locked} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          {current.data?.pptUrl && <p className="small"><a href={current.data.pptUrl} target="_blank" rel="noreferrer">View the PPT you submitted</a></p>}
        </section>
        {!locked && <div className="row"><button className="btn" disabled={busy}>{busy ? 'Saving…' : me.submission ? 'Update submission' : 'Submit project'}</button></div>}
        <ErrorNote error={error} />
        {saved && <Note kind="good">Submission saved. You can update it until round 1 closes.</Note>}
      </form>
    </>
  )
}

export function Round2Page() {
  const { me, refreshMe } = useSession()
  const list = useLoad(() => api<ProblemStatement[]>('GET', '/round2/problem-statements'), [me?.team?.round2])
  const [pick, setPick] = useState('')
  const [paymentId, setPaymentId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const { busy, error, run } = useAction()
  const now = useNow()
  if (!me) return <Loading />
  const team = me.team
  if (team?.round1Result !== 'selected') return <><PageHead title="Round 2" /><Note>Round 2 is for the teams selected in round 1.</Note></>
  const hold = me.hold
  const left = hold?.state === 'held' ? Math.max(0, hold.expiresAt - now) : 0
  const mm = String(Math.floor(left / 60000)).padStart(2, '0'), ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')
  const title = (id?: string) => list.data?.find((p) => p.psId === id)?.title ?? id

  if (hold?.state === 'held' && left === 0) {
    // Timer ran out on screen: the server releases the slot; refresh to show it.
    setTimeout(() => { void refreshMe(); void list.reload() }, 1500)
  }

  if (team.round2 === 'confirmed') return <><PageHead title="Round 2" /><Note kind="good">Your slot for <b>{title(team.round2Ps)}</b> is confirmed. <a href="#/ticket">Open your ticket</a></Note></>
  if (team.round2 === 'pending_verification') return <><PageHead title="Round 2" /><Note kind="wait">You booked <b>{title(team.round2Ps)}</b>. A volunteer is checking payment {hold?.paymentId}. You'll get an email when it's done.</Note></>

  if (hold?.state === 'held') {
    return (
      <>
        <PageHead title="Pay to keep your slot">You're holding a slot for <b>{title(hold.psId)}</b>. Pay and confirm before the timer ends, or the slot goes back to the pool.</PageHead>
        <div className="stack">
          <section className="panel">
            <p className={`big-clock ${left < 120000 ? 'low' : ''}`} aria-live="off">{mm}:{ss}</p>
            <p className="muted">Time left on your hold</p>
          </section>
          <section className="panel">
            <h2>1. Pay the fee</h2>
            <p>Pay {me.settings.feeAmount != null ? <b>₹{me.settings.feeAmount}</b> : 'the fee'} using the college payment page. Use the team lead's email so the receipt reaches you.</p>
            {me.settings.paymentLink ? <p><a className="btn" href={me.settings.paymentLink} target="_blank" rel="noreferrer">Open the payment page</a></p> : <Note kind="wait">The payment link has not been set yet. Ask the organisers.</Note>}
          </section>
          <form className="panel" onSubmit={async (e) => {
            e.preventDefault()
            const ok = await run(async () => {
              if (!file) throw new Error('Add the payment receipt PDF')
              const receiptKey = await uploadPdf('/round2/receipt-upload-url', file)
              return api('POST', '/round2/confirm', { holdId: hold.holdId, paymentId, receiptKey })
            })
            if (ok) await refreshMe()
          }}>
            <h2>2. Confirm your payment</h2>
            <Field label="Payment ID" hint="It's on your receipt, e.g. pay_N1x2Ab3Cd4Ef5G"><input required value={paymentId} onChange={(e) => setPaymentId(e.target.value)} /></Field>
            <Field label="Receipt (PDF)" hint="The PDF receipt from the payment email. Screenshots are flagged for a manual check."><input type="file" required accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
            <ErrorNote error={error} />
            <div className="row">
              <button className="btn" disabled={busy || left === 0}>{busy ? 'Confirming…' : 'Confirm payment'}</button>
              <button type="button" className="btn quiet" disabled={busy} onClick={async () => { if (await run(() => api('DELETE', '/round2/hold'))) { await refreshMe(); void list.reload() } }}>Give up this slot</button>
            </div>
          </form>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHead title="Pick your problem statement">
        {me.settings.round2Open ? `Picking holds a slot for ${me.settings.holdMinutes} minutes while you pay. Slots go first come, first served.` : 'Slot booking is not open yet. We will email you when it opens.'}
      </PageHead>
      {team.round2 === 'rejected' && <Note kind="bad">Your last payment was rejected: {team.rejectionReason}. You can book again.</Note>}
      {team.round2 === 'released' && <Note kind="wait">Your previous hold ended without a confirmed payment. Pick again if slots are left.</Note>}
      <form className="stack" style={{ marginTop: 18 }} onSubmit={async (e) => {
        e.preventDefault()
        const ok = await run(() => api('POST', '/round2/hold', { problemStatementId: pick }))
        if (ok) await refreshMe()
        else void list.reload()
      }}>
        <section className="panel">
          {list.loading ? <Loading /> : <ErrorNote error={list.error} />}
          <div className="ps-list" role="radiogroup">
            {list.data?.map((p) => {
              const full = (p.slotsLeft ?? 0) === 0
              return (
                <label key={p.psId} className={`ps-option ${full ? 'full' : ''}`}>
                  <input type="radio" name="ps2" value={p.psId} disabled={full || !me.settings.round2Open} checked={pick === p.psId} onChange={() => setPick(p.psId)} />
                  <span><b>{p.title}</b><br /><span className="small muted">{p.domain}</span></span>
                  <span className={`tag ${full ? 'bad' : 'good'}`}>{full ? 'Full' : `${p.slotsLeft} left`}</span>
                </label>
              )
            })}
          </div>
        </section>
        <ErrorNote error={error} />
        <div className="row">
          <button className="btn" disabled={!pick || busy || !me.settings.round2Open}>{busy ? 'Holding…' : 'Hold this slot and pay'}</button>
          <button type="button" className="btn quiet" onClick={() => void list.reload()}>Refresh slots</button>
        </div>
      </form>
    </>
  )
}

export function TicketPage() {
  const t = useLoad(() => api<{ teamName: string; token: string }>('GET', '/me/ticket'))
  const [img, setImg] = useState('')
  useEffect(() => { if (t.data) QRCode.toDataURL(t.data.token, { margin: 1, width: 560, errorCorrectionLevel: 'M' }).then(setImg) }, [t.data])
  return (
    <>
      <PageHead title="Your ticket">Show this QR code at the venue entrance. One scan checks in your whole team.</PageHead>
      {t.loading ? <Loading /> : t.error ? <Note kind="wait">{t.error}</Note> : (
        <div className="ticket">
          <h2>{t.data!.teamName}</h2>
          {img && <img src={img} alt={`Check-in QR code for ${t.data!.teamName}`} />}
          <p className="small">SSN Hacks, 9–10 January 2027</p>
          <button className="btn quiet" style={{ color: '#4b3a7a' }} onClick={() => print()}>Print ticket</button>
        </div>
      )}
      <p className="small muted" style={{ marginTop: 16 }}><button className="linkish" onClick={() => go('/')}>Back to overview</button></p>
    </>
  )
}
