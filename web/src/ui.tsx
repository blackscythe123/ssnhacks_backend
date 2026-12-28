import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { ActionIcon, Alert, Anchor, Badge, Button, Group, Loader, Modal, Radio, Stack, Text, Title, Tooltip, useComputedColorScheme, useMantineColorScheme, type ButtonProps } from '@mantine/core'
import { IconAlertTriangle, IconCircleCheck, IconClock, IconExternalLink, IconFileTypePdf, IconInfoCircle, IconMoon, IconSun, IconUpload } from '@tabler/icons-react'
import { ApiError } from './api'

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const reload = useCallback(() => {
    setLoading(true)
    return fn().then((d) => { setData(d); setError(null) }).catch((e) => setError(e instanceof Error ? e.message : String(e))).finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { void reload() }, [reload])
  return { data, error, loading, reload, setData }
}

/** Runs an action, tracking busy state and the error message to show. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null)
    try { return await fn() } catch (e) { setError(e instanceof ApiError || e instanceof Error ? e.message : String(e)); return undefined } finally { setBusy(false) }
  }, [])
  return { busy, error, run, setError }
}

export const PageHead = ({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) => (
  <header className="page-head">
    <div><Title order={1}>{title}</Title>{children && <Text c="dimmed" mt={6} maw="68ch">{children}</Text>}</div>
    {actions && <Group gap="sm">{actions}</Group>}
  </header>
)

export const Panel = ({ title, children, className = '', ...rest }: { title?: ReactNode } & Omit<ComponentProps<'section'>, 'title'>) => (
  <section className={`panel ${className}`} {...rest}>{title && <Title order={2} size="h3">{title}</Title>}{children}</section>
)

type Kind = 'good' | 'wait' | 'bad'
const COLOR: Record<Kind, string> = { good: 'mint', wait: 'gold', bad: 'coral' }
const ICON = { good: IconCircleCheck, wait: IconClock, bad: IconAlertTriangle }
export const Note = ({ kind, children }: { kind?: Kind; children: ReactNode }) => {
  const Icon = kind ? ICON[kind] : IconInfoCircle
  return <Alert role={kind === 'bad' ? 'alert' : 'status'} color={kind ? COLOR[kind] : 'gray'} icon={<Icon />} styles={{ message: { fontSize: '1rem', color: 'var(--mantine-color-text)' } }}>{children}</Alert>
}

export const ErrorNote = ({ error }: { error: string | null }) => (error ? <Note kind="bad">{error}</Note> : null)

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <Group gap="sm" role="status"><Loader size="sm" /><Text c="dimmed">{what}…</Text></Group>
}

/** A link that looks like a button. */
export const LinkButton = (p: ButtonProps & ComponentProps<'a'>) => <Button component="a" {...p} />
/** Opens in a new tab. */
export const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <Anchor href={href} target="_blank" rel="noreferrer">{children} <IconExternalLink size={15} aria-hidden style={{ verticalAlign: -2 }} /></Anchor>
)

/** A PDF inside the page. Most phones cannot show one there, so they get told to open it instead. */
export const PdfView = ({ src, title }: { src: string; title: string }) => navigator.pdfViewerEnabled === false
  ? <Note>This browser cannot show PDFs inside the page. Open it in a new tab with the link below.</Note>
  : <iframe className="viewer" src={`${src}#navpanes=0&view=FitH`} title={title} />

/** Links to stored PDFs last 5 minutes, so this asks for a new one on each click. */
export function OpenPdf({ link, children }: { link: () => Promise<string | null | undefined>; children: ReactNode }) {
  const { error, run } = useAction()
  return (
    <div>
      <Anchor component="button" type="button" onClick={async () => {
        const tab = window.open('', '_blank') // opened before waiting, or the browser blocks it
        if (tab) tab.opener = null
        const url = await run(link)
        if (url && tab) tab.location.href = url; else tab?.close()
      }}>{children} <IconExternalLink size={15} aria-hidden style={{ verticalAlign: -2 }} /></Anchor>
      <ErrorNote error={error} />
    </div>
  )
}

/** Asks once more before something that cannot be undone. */
export function Confirm({ opened, onClose, title, action, danger, busy, blocked, onConfirm, children }: { opened: boolean; onClose: () => void; title: string; action: string; danger?: boolean; busy?: boolean; blocked?: boolean; onConfirm: () => void; children: ReactNode }) {
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered closeButtonProps={{ 'aria-label': 'Close' }}>
      <Stack>
        <div>{children}</div>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button color={danger ? 'coral' : undefined} loading={busy} disabled={blocked} onClick={onConfirm}>{action}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}

/** PDF picker: click it or drop a file on it. */
export function FileField({ label, hint, file, onFile, required, disabled }: { label: ReactNode; hint?: ReactNode; file: File | null; onFile: (f: File | null) => void; required?: boolean; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  useEffect(() => { if (!file && input.current) input.current.value = '' }, [file])
  return (
    <label className="file" data-over={over || undefined} data-disabled={disabled || undefined}
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault(); setOver(false)
        if (disabled || !e.dataTransfer.files[0] || !input.current) return
        input.current.files = e.dataTransfer.files
        onFile(e.dataTransfer.files[0])
      }}>
      <span className="file-label">{label}</span>
      <input ref={input} type="file" accept="application/pdf,.pdf" required={required} disabled={disabled} onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      <span className="file-box">
        {file ? <IconFileTypePdf aria-hidden /> : <IconUpload aria-hidden />}
        <span>{file ? <><b>{file.name}</b> <span className="muted">{(file.size / 1048576).toFixed(1)} MB. Click to change.</span></> : 'Choose a PDF, or drop it here'}</span>
      </span>
      {hint && <span className="hint">{hint}</span>}
    </label>
  )
}

/** One problem statement in a pick-one list. */
export function Choice({ name, value, title, detail, tag, checked, disabled, required, onPick }: { name: string; value: string; title: string; detail?: string; tag: ReactNode; checked: boolean; disabled?: boolean; required?: boolean; onPick: () => void }) {
  return (
    <label className="choice" data-disabled={disabled || undefined}>
      <Radio name={name} value={value} checked={checked} disabled={disabled} required={required} onChange={onPick} />
      <span className="choice-text"><b>{title}</b>{detail && <span className="muted small">{detail}</span>}</span>
      {tag}
    </label>
  )
}

export function ThemeToggle() {
  const { setColorScheme } = useMantineColorScheme()
  const next = useComputedColorScheme('dark') === 'dark' ? 'light' : 'dark'
  return (
    <Tooltip label={`Switch to ${next} theme`}>
      <ActionIcon variant="default" size="lg" aria-label={`Switch to ${next} theme`} onClick={() => setColorScheme(next)}>
        {next === 'light' ? <IconSun size={18} /> : <IconMoon size={18} />}
      </ActionIcon>
    </Tooltip>
  )
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), intervalMs); return () => clearInterval(t) }, [intervalMs])
  return now
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'

const STATUS: Record<string, [string, Kind | '']> = {
  pending: ['Waiting for results', 'wait'], selected: ['Selected', 'good'], not_selected: ['Not selected', 'bad'],
  none: ['No slot yet', ''], held: ['Slot held', 'wait'], pending_verification: ['Payment being checked', 'wait'],
  receipt_needed: ['New receipt needed', 'wait'],
  confirmed: ['Confirmed', 'good'], rejected: ['Payment rejected', 'bad'], released: ['Slot released', ''],
}
export const Tag = ({ kind, children }: { kind?: Kind | ''; children: ReactNode }) => <Badge color={kind ? COLOR[kind] : 'gray'}>{children}</Badge>
export const Status = ({ value }: { value: string }) => {
  const [label, kind] = STATUS[value] ?? [value, '']
  return <Tag kind={kind}>{label}</Tag>
}
