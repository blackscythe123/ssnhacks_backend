import { useCallback, useEffect, useState, type ReactNode } from 'react'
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

export const PageHead = ({ title, children }: { title: string; children?: ReactNode }) => (
  <header className="page-head"><h1>{title}</h1>{children && <p className="muted">{children}</p>}</header>
)

export const Note = ({ kind, children }: { kind?: 'good' | 'wait' | 'bad'; children: ReactNode }) => (
  <div className={`note ${kind ?? ''}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</div>
)

export const ErrorNote = ({ error }: { error: string | null }) => (error ? <Note kind="bad">{error}</Note> : null)

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <p className="muted" role="status">{what}…</p>
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <span className="hint">{hint}</span>}</label>
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), intervalMs); return () => clearInterval(t) }, [intervalMs])
  return now
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'

const STATUS: Record<string, [string, 'good' | 'wait' | 'bad' | '']> = {
  pending: ['Waiting for results', 'wait'], selected: ['Selected', 'good'], not_selected: ['Not selected', 'bad'],
  none: ['No slot yet', ''], held: ['Slot held', 'wait'], pending_verification: ['Payment being checked', 'wait'],
  confirmed: ['Confirmed', 'good'], rejected: ['Payment rejected', 'bad'], released: ['Slot released', ''],
}
export const Status = ({ value }: { value: string }) => {
  const [label, kind] = STATUS[value] ?? [value, '']
  return <span className={`tag ${kind}`}>{label}</span>
}
