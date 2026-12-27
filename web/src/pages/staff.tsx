import { useEffect, useRef, useState, type FormEvent } from 'react'
import jsQR from 'jsqr'
import { api, type ProblemStatement, type Team } from '../api'
import { API_URL } from '../env'
import { go } from '../router'
import { loadSession } from '../api'
import { ErrorNote, Field, Loading, Note, PageHead, Status, fmtDate, useAction, useLoad } from '../ui'

// ---------------- reviewer ----------------
interface Assignment { teamId: string; teamName: string; problemStatement: string; scored: boolean; total: number | null }

export function ReviewList() {
  const a = useLoad(() => api<Assignment[]>('GET', '/review/assignments'))
  const done = a.data?.filter((x) => x.scored).length ?? 0
  return (
    <>
      <PageHead title="Submissions to score">{a.data ? `${done} of ${a.data.length} scored. You can change a score until results are frozen.` : 'Projects assigned to you.'}</PageHead>
      {a.loading ? <Loading /> : <ErrorNote error={a.error} />}
      {a.data?.length === 0 && <Note>Nothing is assigned to you yet. The organisers assign submissions after round 1 closes.</Note>}
      {!!a.data?.length && (
        <section className="panel table-wrap">
          <table>
            <thead><tr><th>Team</th><th>Problem statement</th><th>Your score</th></tr></thead>
            <tbody>{a.data.map((x) => (
              <tr key={x.teamId} className="clickable" onClick={() => go(`/review/${x.teamId}`)}>
                <td><a href={`#/review/${x.teamId}`}>{x.teamName}</a></td><td>{x.problemStatement}</td>
                <td>{x.scored ? <span className="tag good">{x.total}</span> : <span className="tag wait">Not scored</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </>
  )
}

interface ReviewDetail {
  teamId: string; teamName: string; problemStatement: ProblemStatement | null; videoUrl: string; repoUrl: string; deployedUrl: string | null; pptUrl: string
  criteria: { id: string; label: string; max: number }[]; myReview: { scores: Record<string, number>; comment: string } | null
}

export function ReviewScore({ teamId }: { teamId: string }) {
  const d = useLoad(() => api<ReviewDetail>('GET', `/review/submissions/${teamId}`), [teamId])
  const [scores, setScores] = useState<Record<string, string>>({})
  const [comment, setComment] = useState('')
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!d.data) return
    setScores(Object.fromEntries(d.data.criteria.map((c) => [c.id, d.data!.myReview?.scores[c.id]?.toString() ?? ''])))
    setComment(d.data.myReview?.comment ?? '')
  }, [d.data])
  if (d.loading) return <Loading />
  if (d.error || !d.data) return <ErrorNote error={d.error} />
  const x = d.data
  const total = x.criteria.reduce((a, c) => a + (Number(scores[c.id]) || 0), 0)
  const max = x.criteria.reduce((a, c) => a + c.max, 0)
  return (
    <>
      <PageHead title={x.teamName}>{x.problemStatement?.title}</PageHead>
      <div className="stack">
        <section className="panel">
          <h2>Their work</h2>
          <ul className="stack" style={{ margin: 0, paddingLeft: 18 }}>
            <li><a href={x.videoUrl} target="_blank" rel="noreferrer">Watch the demo video</a></li>
            <li><a href={x.repoUrl} target="_blank" rel="noreferrer">Open the GitHub repo</a></li>
            <li><a href={x.pptUrl} target="_blank" rel="noreferrer">Read the presentation (PDF)</a> <span className="small muted">link works for 5 minutes; reload the page for a new one</span></li>
            {x.deployedUrl && <li><a href={x.deployedUrl} target="_blank" rel="noreferrer">Try the live project</a></li>}
          </ul>
        </section>
        <form className="panel" onSubmit={async (e: FormEvent) => {
          e.preventDefault(); setSaved(false)
          const ok = await run(() => api('PUT', `/review/submissions/${teamId}/score`, { scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Number(v)])), comment }))
          if (ok) setSaved(true)
        }}>
          <h2>Your score</h2>
          <div className="score-grid">
            {x.criteria.map((c) => (
              <label className="score-row" key={c.id}>
                <span>{c.label} <span className="muted small">out of {c.max}</span></span>
                <input type="number" required min={0} max={c.max} step={0.5} value={scores[c.id] ?? ''} onChange={(e) => setScores((s) => ({ ...s, [c.id]: e.target.value }))} />
              </label>
            ))}
          </div>
          <p><b>Total {total}</b> <span className="muted">of {max}</span></p>
          <Field label="Notes for the organisers (optional)"><textarea maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          <ErrorNote error={error} />
          {saved && <Note kind="good">Score saved. <a href="#/review">Back to your list</a></Note>}
          <div className="row"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save score'}</button><a href="#/review">Back to list</a></div>
        </form>
      </div>
    </>
  )
}

// ---------------- admin ----------------
type TeamRow = Team & { submitted: boolean; problemStatementId: string | null; reviews: number; paymentId: string | null; createdAt: string }

export function AdminTeams() {
  const t = useLoad(() => api<TeamRow[]>('GET', '/admin/teams'))
  const [q, setQ] = useState('')
  const rows = (t.data ?? []).filter((r) => !q || `${r.name} ${r.leaderEmail} ${r.members.map((m) => m.name).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
  async function downloadCsv() {
    const s = loadSession()
    const headers: Record<string, string> = s?.mode === 'dev' ? { 'x-dev-user': `${s.sub}|${s.email}|${s.roles.join(',')}` } : s ? { authorization: `Bearer ${s.tokens.idToken}` } : {}
    const res = await fetch(`${API_URL}/admin/teams?format=csv`, { headers })
    const url = URL.createObjectURL(await res.blob())
    Object.assign(document.createElement('a'), { href: url, download: 'ssnhacks-teams.csv' }).click()
    URL.revokeObjectURL(url)
  }
  const count = (f: (r: TeamRow) => boolean) => t.data?.filter(f).length ?? 0
  return (
    <>
      <PageHead title="Teams">{t.data ? `${t.data.length} registered, ${count((r) => r.submitted)} submitted, ${count((r) => r.round1Result === 'selected')} selected, ${count((r) => r.round2 === 'confirmed')} confirmed, ${count((r) => !!r.checkedInAt)} checked in.` : 'Everyone who registered.'}</PageHead>
      <div className="row" style={{ marginBottom: 16 }}>
        <input placeholder="Search by team, lead email or member" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360 }} aria-label="Search teams" />
        <button className="btn quiet" onClick={() => void downloadCsv()}>Download CSV</button>
      </div>
      {t.loading ? <Loading /> : <ErrorNote error={t.error} />}
      <section className="panel table-wrap">
        <table>
          <thead><tr><th>Team</th><th>Lead</th><th>Size</th><th>Submitted</th><th>Reviews</th><th>Round 1</th><th>Round 2</th><th>Checked in</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.teamId}>
              <td>{r.name}</td><td className="small">{r.leaderEmail}</td><td>{r.members.length}</td>
              <td>{r.submitted ? <span className="tag good">{r.problemStatementId}</span> : <span className="tag">No</span>}</td>
              <td>{r.reviews}</td><td><Status value={r.round1Result} /></td>
              <td><Status value={r.round2} />{r.paymentId && <div className="small muted">{r.paymentId}</div>}</td>
              <td className="small">{r.checkedInAt ? fmtDate(r.checkedInAt) : ''}</td>
            </tr>
          ))}</tbody>
        </table>
        {t.data && rows.length === 0 && <p className="muted">{q ? 'No team matches that search.' : 'No teams have registered yet.'}</p>}
      </section>
    </>
  )
}

const blankPs = { psId: '', title: '', domain: '', brief: '', capacity: '5' }
export function AdminProblems() {
  const list = useLoad(() => api<ProblemStatement[]>('GET', '/problem-statements'))
  const [form, setForm] = useState(blankPs)
  const [editing, setEditing] = useState(false)
  const { busy, error, run } = useAction()
  const f = (k: keyof typeof blankPs) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm((x) => ({ ...x, [k]: e.target.value })) })
  return (
    <>
      <PageHead title="Problem statements">Round 2 slots set how many selected teams can book each one.</PageHead>
      <div className="stack">
        <section className="panel table-wrap">
          {list.loading ? <Loading /> : <ErrorNote error={list.error} />}
          <table>
            <thead><tr><th>ID</th><th>Title</th><th>Domain</th><th>Round 2 slots</th><th /></tr></thead>
            <tbody>{list.data?.map((p) => (
              <tr key={p.psId}><td>{p.psId}</td><td>{p.title}</td><td>{p.domain}</td><td>{p.taken} of {p.capacity} taken</td>
                <td><button className="linkish" onClick={() => { setEditing(true); setForm({ ...p, capacity: String(p.capacity) }) }}>Edit</button></td></tr>
            ))}</tbody>
          </table>
          {list.data?.length === 0 && <p className="muted">No problem statements yet. Add the first one below.</p>}
        </section>
        <form className="panel" onSubmit={async (e) => {
          e.preventDefault()
          if (await run(() => api('PUT', '/admin/problem-statements', { ...form, capacity: Number(form.capacity) }))) { setForm(blankPs); setEditing(false); void list.reload() }
        }}>
          <h2>{editing ? `Edit ${form.psId}` : 'Add a problem statement'}</h2>
          <div className="split">
            <Field label="ID" hint="Short and permanent, e.g. AI-03"><input required pattern="[A-Za-z0-9-]{1,40}" disabled={editing} {...f('psId')} /></Field>
            <Field label="Domain"><input required maxLength={60} {...f('domain')} /></Field>
            <Field label="Round 2 slots"><input type="number" required min={0} max={1000} {...f('capacity')} /></Field>
          </div>
          <Field label="Title"><input required maxLength={160} {...f('title')} /></Field>
          <Field label="Brief"><textarea maxLength={4000} {...f('brief')} /></Field>
          <ErrorNote error={error} />
          <div className="row"><button className="btn" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add problem statement'}</button>
            {editing && <button type="button" className="btn quiet" onClick={() => { setEditing(false); setForm(blankPs) }}>Cancel</button>}</div>
        </form>
      </div>
    </>
  )
}

interface Ranked { rank: number; teamId: string; teamName: string; normalized: number; rawMean: number; reviews: number; round1Result: string }
export function AdminJudging() {
  const results = useLoad(() => api<Ranked[]>('GET', '/admin/results'))
  const reviewers = useLoad(() => api<{ sub: string; email: string }[]>('GET', '/admin/reviewers'))
  const [count, setCount] = useState('30')
  const [notify, setNotify] = useState(true)
  const [msg, setMsg] = useState<string | null>(null)
  const { busy, error, run } = useAction()
  return (
    <>
      <PageHead title="Judging and results">Scores are normalised per judge, so a strict judge and a generous judge count equally.</PageHead>
      <div className="stack">
        <section className="panel">
          <h2>1. Assign submissions</h2>
          <p className="muted">{reviewers.data ? `${reviewers.data.length} reviewer${reviewers.data.length === 1 ? '' : 's'} have signed in: ${reviewers.data.map((r) => r.email).join(', ') || 'none yet'}.` : 'Loading reviewers…'} Reviewers show up here after they sign in once. Only submissions not yet assigned are handed out.</p>
          <div className="row"><button className="btn" disabled={busy} onClick={async () => { const r = await run(() => api('POST', '/admin/review/assign', {})); if (r) setMsg(`Assigned ${r.assignedTeams} submissions, ${r.perTeam} reviewers each.`) }}>Assign submissions</button></div>
        </section>
        <section className="panel">
          <h2>2. Ranking</h2>
          {results.loading ? <Loading /> : <ErrorNote error={results.error} />}
          {results.data?.length === 0 && <p className="muted">No scores yet.</p>}
          {!!results.data?.length && (
            <div className="table-wrap"><table>
              <thead><tr><th>Rank</th><th>Team</th><th>Normalised</th><th>Raw average</th><th>Reviews</th><th>Result</th></tr></thead>
              <tbody>{results.data.map((r) => (
                <tr key={r.teamId}><td>{r.rank}</td><td>{r.teamName}</td><td>{r.normalized.toFixed(2)}</td><td>{r.rawMean.toFixed(1)}</td><td>{r.reviews}</td><td><Status value={r.round1Result} /></td></tr>
              ))}</tbody>
            </table></div>
          )}
          <button className="btn quiet" onClick={() => void results.reload()}>Refresh ranking</button>
        </section>
        <section className="panel">
          <h2>3. Select teams for round 2</h2>
          <div className="row">
            <Field label="How many teams"><input type="number" min={1} max={500} value={count} onChange={(e) => setCount(e.target.value)} style={{ width: 120 }} /></Field>
            <label className="row small"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email every team their result</label>
          </div>
          <div className="row"><button className="btn" disabled={busy} onClick={async () => {
            const r = await run(() => api('POST', '/admin/results/select', { count: Number(count), notify }))
            if (r) { setMsg(`${r.selected} teams selected, ${r.notSelected} not selected.${notify ? ' Emails queued.' : ''}`); void results.reload() }
          }}>Select top {count}</button></div>
        </section>
        <ErrorNote error={error} />
        {msg && <Note kind="good">{msg}</Note>}
      </div>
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
  useEffect(() => { if (s.data) setForm(s.data) }, [s.data])
  if (!form) return s.error ? <ErrorNote error={s.error} /> : <Loading />
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { setSaved(false); setForm({ ...form, [k]: v }) }
  return (
    <>
      <PageHead title="Event settings">Changes apply immediately for everyone.</PageHead>
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api('PUT', '/admin/settings', form))) setSaved(true) }}>
        <section className="panel">
          <h2>Round 1</h2>
          <label className="row"><input type="checkbox" checked={form.round1Open} onChange={(e) => set('round1Open', e.target.checked)} /> Registration and submissions open</label>
          <div className="split">
            <Field label="Submission deadline" hint="Leave empty for no deadline"><input type="datetime-local" value={toLocal(form.round1Deadline)} onChange={(e) => set('round1Deadline', e.target.value ? new Date(e.target.value).toISOString() : null)} /></Field>
            <Field label="Max team size"><input type="number" min={1} max={10} value={form.maxTeamSize} onChange={(e) => set('maxTeamSize', Number(e.target.value))} /></Field>
            <Field label="Reviewers per submission"><input type="number" min={1} max={10} value={form.reviewersPerTeam} onChange={(e) => set('reviewersPerTeam', Number(e.target.value))} /></Field>
          </div>
        </section>
        <section className="panel">
          <h2>Round 2</h2>
          <label className="row"><input type="checkbox" checked={form.round2Open} onChange={(e) => set('round2Open', e.target.checked)} /> Slot booking open (this also freezes judges' scores)</label>
          <div className="split">
            <Field label="Hold time (minutes)" hint="How long a team has to pay after picking"><input type="number" min={1} max={120} value={form.holdMinutes} onChange={(e) => set('holdMinutes', Number(e.target.value))} /></Field>
            <Field label="Fee (₹)"><input type="number" min={0} value={form.feeAmount ?? ''} onChange={(e) => set('feeAmount', e.target.value === '' ? null : Number(e.target.value))} /></Field>
          </div>
          <Field label="Payment link" hint="The college Razorpay page"><input type="url" value={form.paymentLink} onChange={(e) => set('paymentLink', e.target.value)} /></Field>
        </section>
        <section className="panel">
          <h2>Scoring criteria</h2>
          {form.criteria.map((c, i) => (
            <div className="row" key={i}>
              <input aria-label="Criterion" value={c.label} onChange={(e) => set('criteria', form.criteria.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} style={{ flex: 1 }} />
              <input aria-label="Max points" type="number" min={1} max={100} value={c.max} onChange={(e) => set('criteria', form.criteria.map((x, j) => (j === i ? { ...x, max: Number(e.target.value) } : x)))} style={{ width: 90 }} />
            </div>
          ))}
          <p className="hint">Change criteria before judging starts. Scores already given keep their old criteria.</p>
        </section>
        <ErrorNote error={error} />
        {saved && <Note kind="good">Settings saved.</Note>}
        <div className="row"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button></div>
      </form>
    </>
  )
}

// ---------------- volunteer ----------------
interface QueueItem { teamId: string; teamName: string; problemStatement: string; state: string; paymentId: string | null; submittedAt: string | null; flags: Record<string, boolean> | null }
const FLAG_TEXT: Record<string, string> = { noText: 'Receipt has no text (likely a screenshot)', paymentIdNotFound: 'Payment ID not found in receipt', amountNotFound: 'Fee amount not found in receipt' }
const flagList = (f: Record<string, boolean> | null) => Object.entries(f ?? {}).filter(([, v]) => v).map(([k]) => FLAG_TEXT[k] ?? k)

export function VerifyQueue() {
  const q = useLoad(() => api<QueueItem[]>('GET', '/verify/queue'))
  return (
    <>
      <PageHead title="Payments to check">Oldest first. Open a team, compare the receipt with the payment ID, then approve or reject.</PageHead>
      <div className="row" style={{ marginBottom: 16 }}><button className="btn quiet" onClick={() => void q.reload()}>Refresh</button></div>
      {q.loading ? <Loading /> : <ErrorNote error={q.error} />}
      {q.data?.length === 0 && <Note kind="good">Nothing waiting. New payments appear here as teams confirm them.</Note>}
      {!!q.data?.length && (
        <section className="panel table-wrap"><table>
          <thead><tr><th>Team</th><th>Problem statement</th><th>Payment ID</th><th>Sent</th><th>Checks</th></tr></thead>
          <tbody>{q.data.map((x) => {
            const flags = flagList(x.flags)
            return (
              <tr key={x.teamId} className="clickable" onClick={() => go(`/verify/${x.teamId}`)}>
                <td><a href={`#/verify/${x.teamId}`}>{x.teamName}</a></td><td>{x.problemStatement}</td><td>{x.paymentId}</td><td className="small">{fmtDate(x.submittedAt)}</td>
                <td>{flags.length ? <span className="tag bad">{flags.length} to look at</span> : <span className="tag good">Looks fine</span>}</td>
              </tr>
            )
          })}</tbody>
        </table></section>
      )}
    </>
  )
}

interface VerifyDetail { teamId: string; teamName: string; leaderEmail: string; members: { name: string }[]; problemStatement: string; state: string; paymentId: string | null; submittedAt: string | null; flags: Record<string, boolean> | null; receiptText: string; receiptUrl: string | null; feeAmount: number | null }
export function VerifyTeam({ teamId }: { teamId: string }) {
  const d = useLoad(() => api<VerifyDetail>('GET', `/verify/${teamId}`), [teamId])
  const [reason, setReason] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const { busy, error, run } = useAction()
  if (d.loading) return <Loading />
  if (!d.data) return <ErrorNote error={d.error} />
  const x = d.data
  const flags = flagList(x.flags)
  return (
    <>
      <PageHead title={x.teamName}>{x.problemStatement}. Lead {x.leaderEmail}.</PageHead>
      <div className="stack">
        <section className="panel">
          <div className="split">
            <div><p className="muted small">Payment ID</p><p><b>{x.paymentId}</b></p></div>
            <div><p className="muted small">Expected fee</p><p><b>{x.feeAmount != null ? `₹${x.feeAmount}` : 'Not set'}</b></p></div>
            <div><p className="muted small">Sent</p><p>{fmtDate(x.submittedAt)}</p></div>
          </div>
          {flags.length ? <Note kind="bad"><b>Look closely:</b> {flags.join('. ')}.</Note> : <Note kind="good">The payment ID and fee were both found in the receipt text.</Note>}
          {x.receiptUrl && <p><a className="btn quiet" href={x.receiptUrl} target="_blank" rel="noreferrer">Open the receipt PDF</a></p>}
          <details><summary>Text found in the receipt</summary><pre className="receipt">{x.receiptText || '(none)'}</pre></details>
        </section>
        {done ? <Note kind="good">{done} <a href="#/verify">Back to the queue</a></Note> : x.state !== 'pending' ? <Note>This team is {x.state === 'confirmed' ? 'already approved' : `in state "${x.state}"`}.</Note> : (
          <section className="panel">
            <h2>Decision</h2>
            <p className="muted">Approve only if the receipt is genuine and the payment ID matches. Rejecting frees the slot and emails the team your reason.</p>
            <Field label="Reason (needed to reject)"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Receipt is a screenshot, please upload the PDF from the email" /></Field>
            <ErrorNote error={error} />
            <div className="row">
              <button className="btn good" disabled={busy} onClick={async () => { if (await run(() => api('POST', `/verify/${teamId}/approve`))) setDone(`${x.teamName} approved. Their ticket has been emailed.`) }}>Approve payment</button>
              <button className="btn danger" disabled={busy || reason.trim().length < 3} onClick={async () => { if (await run(() => api('POST', `/verify/${teamId}/reject`, { reason }))) setDone(`${x.teamName} rejected. Their slot is free again.`) }}>Reject payment</button>
            </div>
          </section>
        )}
      </div>
    </>
  )
}

interface CheckinResult { already: boolean; teamName: string; members: string[]; checkedInAt: string }
export function CheckinPage() {
  const video = useRef<HTMLVideoElement>(null)
  const [scanning, setScanning] = useState(false)
  const [manual, setManual] = useState('')
  const [result, setResult] = useState<CheckinResult | null>(null)
  const { busy, error, run, setError } = useAction()
  const lastToken = useRef('')

  async function submit(token: string) {
    if (!token || token === lastToken.current) return
    lastToken.current = token
    setResult(null)
    const r = await run(() => api<CheckinResult>('POST', '/checkin', { qrToken: token }))
    if (r) setResult(r)
    setTimeout(() => { lastToken.current = '' }, 4000)
  }

  useEffect(() => {
    if (!scanning) return
    let stream: MediaStream | null = null, raf = 0, stopped = false
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      stream = s
      if (stopped || !video.current) return
      video.current.srcObject = s
      void video.current.play()
      const tick = () => {
        const v = video.current
        if (v && v.readyState >= 2) {
          canvas.width = v.videoWidth; canvas.height = v.videoHeight
          ctx.drawImage(v, 0, 0)
          const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
          if (code?.data) void submit(code.data)
        }
        raf = requestAnimationFrame(tick)
      }
      tick()
    }).catch(() => { setError('Camera not available. Allow camera access, or paste the ticket code below.'); setScanning(false) })
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()) }
  }, [scanning])

  return (
    <>
      <PageHead title="Check-in">Scan a team's QR ticket. One scan checks in the whole team; scanning twice is harmless.</PageHead>
      <div className="stack">
        <section className="panel scanner">
          {scanning ? <video ref={video} muted playsInline aria-label="Camera preview" /> : <p className="muted">The camera is off.</p>}
          <div className="row"><button className="btn" onClick={() => setScanning((s) => !s)}>{scanning ? 'Stop camera' : 'Start camera'}</button></div>
        </section>
        {busy && <Loading what="Checking ticket" />}
        <ErrorNote error={error} />
        {result && (
          <Note kind={result.already ? 'wait' : 'good'}>
            <b>{result.teamName}</b> {result.already ? `was already checked in at ${fmtDate(result.checkedInAt)}.` : 'is checked in.'} Members: {result.members.join(', ') || 'none listed'}.
          </Note>
        )}
        <form className="panel" onSubmit={(e) => { e.preventDefault(); lastToken.current = ''; void submit(manual.trim()) }}>
          <Field label="Or paste the ticket code"><input value={manual} onChange={(e) => setManual(e.target.value)} /></Field>
          <div className="row"><button className="btn quiet" disabled={!manual.trim() || busy}>Check in</button></div>
        </form>
      </div>
    </>
  )
}
