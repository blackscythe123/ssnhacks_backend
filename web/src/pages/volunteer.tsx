import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { Anchor, Button, Chip, CopyButton, Group, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconArrowLeft, IconArrowRight, IconCamera, IconCameraOff, IconRefresh } from '@tabler/icons-react'
import { api } from '../api'
import { scan, type Seen } from '../scan'
import { ErrorNote, LinkButton, Loading, Note, OpenPdf, PageHead, Panel, PdfView, Tag, fmtDate, useAction, useLoad } from '../ui'

interface QueueItem { late?: boolean; receiptRequest?: string | null; teamId: string; teamName: string; problemStatement: string; state: string; paymentId: string | null; submittedAt: string | null; flags: Record<string, boolean> | null }
const FLAG_TEXT: Record<string, string> = { noText: 'Receipt has no text (likely a screenshot)', paymentIdNotFound: 'Payment ID not found in receipt', amountNotFound: 'Fee amount not found in receipt' }
const flagList = (f: Record<string, boolean> | null) => Object.entries(f ?? {}).filter(([, v]) => v).map(([k]) => FLAG_TEXT[k] ?? k)

export function VerifyQueue() {
  const q = useLoad(() => api<QueueItem[]>('GET', '/verify/queue'))
  const asked = useLoad(() => api<QueueItem[]>('GET', '/verify/queue?status=receipt_needed'))
  return (
    <>
      <PageHead title="Payments to check" actions={<Button variant="default" leftSection={<IconRefresh size={18} />} onClick={() => { void q.reload(); void asked.reload() }}>Refresh</Button>}>
        {q.data?.length ? `${q.data.length} waiting, oldest first. ` : ''}Compare each receipt with the payment ID, then approve or reject.
      </PageHead>
      {q.loading ? <Loading /> : <ErrorNote error={q.error} />}
      {q.data?.length === 0 && <Note kind="good">Nothing waiting. New payments appear here as teams confirm them.</Note>}
      <div className="items">
        {q.data?.map((x) => {
          const flags = flagList(x.flags)
          return (
            <a key={x.teamId} className="item" href={`#/verify/${x.teamId}`}>
              <span><b>{x.teamName}</b><span className="muted small">{x.problemStatement}</span><span className="muted small">{x.paymentId}, sent {fmtDate(x.submittedAt)}</span></span>
              {flags.length ? <Tag kind="bad">{flags.length} to look at</Tag> : <Tag kind="good">ID and amount found</Tag>}
              <IconArrowRight size={18} aria-hidden />
            </a>
          )
        })}
      </div>
      <ErrorNote error={asked.error} />
      {!!asked.data?.length && (
        <Stack mt="xl" gap="sm">
          <Title order={2} size="h3">Waiting for a new receipt</Title>
          <Text c="dimmed">These teams keep their slot. If one never replies, open it and reject it to free the slot.</Text>
          <div className="items">
            {asked.data.map((x) => (
              <a key={x.teamId} className="item" href={`#/verify/${x.teamId}`}>
                <span><b>{x.teamName}</b><span className="muted small">{x.problemStatement}</span><span className="muted small">Asked: {x.receiptRequest}</span></span>
                <Tag kind="wait">Waiting</Tag><IconArrowRight size={18} aria-hidden />
              </a>
            ))}
          </div>
        </Stack>
      )}
    </>
  )
}

const RECEIPT_REASONS = ['The receipt is a screenshot. Please upload the PDF from the payment email', 'The receipt cannot be read', 'The payment ID does not match the receipt']
const REASONS = ['No new receipt came', 'Payment ID does not match the receipt', 'Amount paid is not the full fee']
interface VerifyDetail { late?: boolean; receiptRequest?: string | null; teamId: string; teamName: string; leaderEmail: string; members: { name: string }[]; problemStatement: string; state: string; paymentId: string | null; submittedAt: string | null; flags: Record<string, boolean> | null; receiptText: string; receiptUrl: string | null; feeAmount: number | null }

export function VerifyTeam({ teamId }: { teamId: string }) {
  const d = useLoad(() => api<VerifyDetail>('GET', `/verify/${teamId}`), [teamId])
  const queue = useLoad(() => api<QueueItem[]>('GET', '/verify/queue'), [teamId])
  const [reason, setReason] = useState('')
  const [form, setForm] = useState<'ask' | 'reject' | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const { busy, error, run, setError } = useAction()
  useEffect(() => { setReason(''); setForm(null); setDone(null); setError(null) }, [teamId, setError])
  if (d.loading) return <Loading />
  // Never show one team's receipt with another team's Approve button.
  if (d.error || !d.data) return <ErrorNote error={d.error} />
  const x = d.data
  const flags = flagList(x.flags)
  const waiting = x.state === 'receipt_needed'
  const show = (f: 'ask' | 'reject' | null) => { setReason(''); setError(null); setForm(f) }
  const next = queue.data?.find((i) => i.teamId !== teamId)
  return (
    <>
      <Anchor href="#/verify"><IconArrowLeft size={16} aria-hidden style={{ verticalAlign: -3 }} /> Back to the queue</Anchor>
      <PageHead title={x.teamName}>{x.problemStatement}</PageHead>
      <div className="desk">
        <Panel title="Receipt">
          {x.receiptUrl ? <><PdfView src={x.receiptUrl} title={`Receipt from ${x.teamName}`} /><OpenPdf link={async () => (await api<VerifyDetail>('GET', `/verify/${teamId}`)).receiptUrl}>Open the receipt PDF</OpenPdf></> : <Text c="dimmed">No receipt was uploaded.</Text>}
          <details><summary>Text found in the receipt</summary><pre className="receipt" tabIndex={0}>{x.receiptText || '(none)'}</pre></details>
        </Panel>
        <div className="desk-side">
          <Panel title="Check these match">
            <dl className="facts">
              <dt>Payment ID</dt><dd><b>{x.paymentId}</b>{x.paymentId && <CopyButton value={x.paymentId}>{({ copied, copy }) => <Anchor component="button" type="button" size="sm" ml={8} onClick={copy}>{copied ? 'Copied' : 'Copy'}</Anchor>}</CopyButton>}</dd>
              <dt>Fee</dt><dd><b>{x.feeAmount != null ? `₹${x.feeAmount}` : 'Not set'}</b></dd>
              <dt>Lead</dt><dd>{x.leaderEmail}</dd>
              <dt>Members</dt><dd>{x.members.map((m) => m.name).join(', ')}</dd>
              <dt>Sent</dt><dd>{fmtDate(x.submittedAt)}</dd>
            </dl>
            {x.late && <Note>Sent after the team lost its slot. Check that this payment is theirs.</Note>}
            {flags.length ? <Note kind="bad"><b>Look closely:</b> {flags.join('. ')}.</Note> : <Note kind="good">The payment ID and fee were both found in the receipt text. Still open it and check it is genuine.</Note>}
          </Panel>
          {done ? (
            <>
              <Note kind="good">{done}</Note>
              {next ? <LinkButton href={`#/verify/${next.teamId}`} rightSection={<IconArrowRight size={18} />}>Next: {next.teamName}</LinkButton> : queue.data && <Text c="dimmed">Nothing else is waiting.</Text>}
            </>
          ) : x.state !== 'pending' && !waiting ? <Note>This team is {x.state === 'confirmed' ? 'already approved' : `in state "${x.state}"`}.</Note> : (
            <Panel title="Decision">
              {waiting && <Note kind="wait">Waiting for a new receipt. The team was told: {x.receiptRequest}</Note>}
              {!form ? waiting ? <Button variant="default" onClick={() => show('reject')}>Reject…</Button> : (
                <>
                  <Text c="dimmed">Approving emails the team their ticket. It cannot be undone here.</Text>
                  <ErrorNote error={error} />
                  <Button color="mint" disabled={busy} onClick={async () => { if (await run(() => api('POST', `/verify/${teamId}/approve`))) setDone(`${x.teamName} approved. Their ticket has been emailed.`) }}>Approve payment</Button>
                  <Button variant="default" disabled={busy} onClick={() => show('ask')}>Ask for a new receipt…</Button>
                  <Button variant="default" disabled={busy} onClick={() => show('reject')}>Reject…</Button>
                </>
              ) : (
                <Stack component="form" onSubmit={async (e) => {
                  e.preventDefault()
                  if (await run(() => api('POST', `/verify/${teamId}/${form === 'ask' ? 'request-receipt' : 'reject'}`, { reason }))) setDone(form === 'ask' ? `Asked ${x.teamName} for a new receipt. Their slot is kept.` : `${x.teamName} rejected. Their slot is free again.`)
                }}>
                  <Text c="dimmed">{form === 'ask' ? 'They keep their slot and get your message by email. They do not pay again.' : 'This frees their slot and emails them your reason. If only the receipt is wrong, ask for a new one instead.'}</Text>
                  <Stack gap={6}>{(form === 'ask' ? RECEIPT_REASONS : REASONS).map((r) => <Chip key={r} variant="outline" checked={reason === r} onChange={() => setReason(r)} styles={{ label: { height: 'auto', whiteSpace: 'normal', padding: '6px 12px' } }}>{r}</Chip>)}</Stack>
                  <TextInput label={form === 'ask' ? 'What is wrong with it?' : 'Reason'} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                  <ErrorNote error={error} />
                  <Button type="submit" color={form === 'ask' ? undefined : 'coral'} disabled={busy || reason.trim().length < 3}>{form === 'ask' ? 'Ask for a new receipt' : 'Reject payment'}</Button>
                  <Button variant="default" disabled={busy} onClick={() => show(null)}>Cancel</Button>
                </Stack>
              )}
            </Panel>
          )}
        </div>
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
  const seen = useRef<Seen>({ token: '', at: 0 })

  async function submit(token: string) {
    setResult(null)
    const r = await run(() => api<CheckinResult>('POST', '/checkin', { qrToken: token }))
    if (r) setResult(r)
  }

  useEffect(() => {
    if (!scanning) return
    let stream: MediaStream | null = null, raf = 0, stopped = false
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true })!
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then((s) => {
      stream = s
      if (stopped || !video.current) return s.getTracks().forEach((t) => t.stop())
      video.current.srcObject = s
      void video.current.play()
      const tick = () => {
        const v = video.current
        if (v && v.readyState >= 2) {
          canvas.width = v.videoWidth; canvas.height = v.videoHeight
          ctx.drawImage(v, 0, 0)
          const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
          if (code?.data) {
            const r = scan(seen.current, code.data, Date.now())
            seen.current = r.seen
            if (r.isNew) void submit(code.data)
          }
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
      <Stack maw={620}>
        {/* The answer sits above the camera, so it is on screen while scanning on a phone. */}
        {busy && <Loading what="Checking ticket" />}
        <ErrorNote error={error} />
        {result && (
          <Note kind={result.already ? 'wait' : 'good'}>
            <Title order={2} size="h3">{result.teamName} {result.already ? 'was already checked in' : 'is checked in.'}</Title>
            {result.already && <Text>At {fmtDate(result.checkedInAt)}.</Text>}
            <Text>Members: {result.members.join(', ') || 'none listed'}</Text>
          </Note>
        )}
        <Panel>
          {scanning ? <video className="camera" ref={video} muted playsInline aria-label="Camera preview" /> : <Text c="dimmed">The camera is off.</Text>}
          <Group><Button variant={scanning ? 'default' : 'filled'} leftSection={scanning ? <IconCameraOff size={18} /> : <IconCamera size={18} />} onClick={() => { setError(null); setScanning((s) => !s) }}>{scanning ? 'Stop camera' : 'Start camera'}</Button></Group>
        </Panel>
        <form className="panel" onSubmit={(e) => { e.preventDefault(); void submit(manual.trim()) }}>
          <TextInput label="Or paste the ticket code" value={manual} onChange={(e) => setManual(e.target.value)} />
          <Group><Button type="submit" variant="default" disabled={!manual.trim() || busy}>Check in</Button></Group>
        </form>
      </Stack>
    </>
  )
}
