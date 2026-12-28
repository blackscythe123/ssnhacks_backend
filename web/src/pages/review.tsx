import { useEffect, useState, type FormEvent } from 'react'
import { Anchor, Button, Group, Progress, SegmentedControl, Slider, Stack, Tabs, Text, Textarea, TextInput } from '@mantine/core'
import { IconArrowLeft, IconArrowRight, IconSearch } from '@tabler/icons-react'
import { api, type ProblemStatement } from '../api'
import { useSession } from '../session'
import { ErrorNote, LinkButton, Loading, Note, Out, PageHead, Panel, PdfView, Tag, useAction, useLoad } from '../ui'

interface Assignment { teamId: string; teamName: string; problemStatement: string; scored: boolean; total: number | null }
type Show = 'all' | 'todo' | 'done'

export function ReviewList() {
  const a = useLoad(() => api<Assignment[]>('GET', '/review/assignments'))
  const [show, setShow] = useState<Show>('all')
  const [q, setQ] = useState('')
  const all = a.data ?? []
  const done = all.filter((x) => x.scored).length
  const next = all.find((x) => !x.scored)
  const rows = all.filter((x) => (show === 'all' || x.scored === (show === 'done')) && `${x.teamName} ${x.problemStatement}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <PageHead title="Submissions to score" actions={next && <LinkButton href={`#/review/${next.teamId}`} rightSection={<IconArrowRight size={18} />}>{done ? 'Score the next one' : 'Start scoring'}</LinkButton>}>
        {a.data ? `${done} of ${all.length} scored. You can change a score until results are frozen.` : 'Projects assigned to you.'}
      </PageHead>
      {a.loading ? <Loading /> : <ErrorNote error={a.error} />}
      {a.data?.length === 0 && <Note>Nothing is assigned to you yet. The organisers assign submissions after round 1 closes.</Note>}
      {!!all.length && (
        <Stack>
          <Progress value={(done / all.length) * 100} color="mint" size="lg" aria-label="Submissions scored" />
          <Group>
            <SegmentedControl aria-label="Which submissions to show" value={show} onChange={(v) => setShow(v as Show)} data={[
              { value: 'all', label: `All ${all.length}` }, { value: 'todo', label: `To score ${all.length - done}` }, { value: 'done', label: `Scored ${done}` },
            ]} />
            <TextInput size="sm" flex="1 1 220px" maw={360} leftSection={<IconSearch size={16} />} placeholder="Search team or problem" aria-label="Search submissions" value={q} onChange={(e) => setQ(e.target.value)} />
          </Group>
          <div className="items">
            {rows.map((x) => (
              <a key={x.teamId} className="item" href={`#/review/${x.teamId}`}>
                <span><b>{x.teamName}</b><span className="muted small">{x.problemStatement}</span></span>
                {x.scored ? <Tag kind="good">Scored {x.total}</Tag> : <Tag kind="wait">Not scored</Tag>}
                <IconArrowRight size={18} aria-hidden />
              </a>
            ))}
          </div>
          {!rows.length && <Text c="dimmed">{q ? 'No submission matches that search.' : show === 'todo' ? 'You have scored everything. Thank you!' : 'Nothing scored yet.'}</Text>}
        </Stack>
      )}
    </>
  )
}

interface ReviewDetail {
  teamId: string; teamName: string; problemStatement: ProblemStatement | null; videoUrl: string; repoUrl: string; deployedUrl: string | null; pptUrl: string
  criteria: { id: string; label: string; max: number }[]; myReview: { scores: Record<string, number>; comment: string } | null
}

/** The player address for a YouTube or Drive link, or null when it has to open in its own tab. */
export function embedUrl(link: string): string | null {
  try {
    const u = new URL(link), host = u.hostname.replace(/^(www|m)\./, '')
    const yt = host === 'youtu.be' ? u.pathname.slice(1) : host === 'youtube.com' ? u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] : null
    if (yt && /^[\w-]{6,20}$/.test(yt)) return `https://www.youtube-nocookie.com/embed/${yt}`
    const drive = host === 'drive.google.com' ? u.pathname.match(/^\/file\/d\/([\w-]+)/)?.[1] : null
    return drive ? `https://drive.google.com/file/d/${drive}/preview` : null
  } catch { return null }
}

export function ReviewScore({ teamId }: { teamId: string }) {
  const { me } = useSession()
  const d = useLoad(() => api<ReviewDetail>('GET', `/review/submissions/${teamId}`), [teamId])
  const list = useLoad(() => api<Assignment[]>('GET', '/review/assignments'), [teamId])
  const [scores, setScores] = useState<Record<string, string>>({})
  const [comment, setComment] = useState('')
  const { busy, error, run } = useAction()
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (!d.data) return
    setSaved(false)
    setScores(Object.fromEntries(d.data.criteria.map((c) => [c.id, d.data!.myReview?.scores[c.id]?.toString() ?? ''])))
    setComment(d.data.myReview?.comment ?? '')
  }, [d.data])
  if (d.loading) return <Loading />
  if (d.error || !d.data) return <ErrorNote error={d.error} />
  const x = d.data
  const total = x.criteria.reduce((a, c) => a + (Number(scores[c.id]) || 0), 0)
  const max = x.criteria.reduce((a, c) => a + c.max, 0)
  const next = list.data?.find((a) => !a.scored && a.teamId !== teamId)
  const frozen = !!me?.settings.round2Open
  const video = embedUrl(x.videoUrl)
  const set = (id: string, v: string) => { setSaved(false); setScores((s) => ({ ...s, [id]: v })) }

  /** The PDF link lasts 5 minutes, so ask for a new one each time. */
  async function openSlides() {
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    const fresh = await run(() => api<ReviewDetail>('GET', `/review/submissions/${teamId}`))
    if (fresh && tab) tab.location.href = fresh.pptUrl
    else tab?.close()
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    setSaved(false)
    const ok = await run(() => api('PUT', `/review/submissions/${teamId}/score`, { scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, Number(v)])), comment }))
    if (ok) setSaved(true)
  }

  return (
    <>
      <Anchor href="#/review"><IconArrowLeft size={16} aria-hidden style={{ verticalAlign: -3 }} /> Back to list</Anchor>
      <PageHead title={x.teamName}>{x.problemStatement?.title}</PageHead>
      <div className="desk">
        <Panel aria-label="Their work">
          <Group gap="lg">
            <Out href={x.videoUrl}>Watch the demo video</Out>
            <Out href={x.repoUrl}>Open the GitHub repo</Out>
            {x.deployedUrl && <Out href={x.deployedUrl}>Try the live project</Out>}
          </Group>
          <Tabs defaultValue="slides" keepMounted={false} key={teamId}>
            <Tabs.List mb="md">
              <Tabs.Tab value="slides">Presentation</Tabs.Tab>
              <Tabs.Tab value="video">Demo video</Tabs.Tab>
              <Tabs.Tab value="brief">Problem statement</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="slides">
              <PdfView src={x.pptUrl} title={`Presentation from ${x.teamName}`} />
              <Anchor component="button" type="button" mt="sm" onClick={() => void openSlides()}>Open the presentation in a new tab</Anchor>
            </Tabs.Panel>
            <Tabs.Panel value="video">
              {video ? <iframe className="viewer video" src={video} title={`Demo video from ${x.teamName}`} allow="fullscreen; encrypted-media" allowFullScreen />
                : <Note>This video cannot play here. Use the "Watch the demo video" link above.</Note>}
            </Tabs.Panel>
            <Tabs.Panel value="brief">
              <Text>{x.problemStatement?.brief || 'No brief was written for this problem statement.'}</Text>
            </Tabs.Panel>
          </Tabs>
        </Panel>
        <div className="desk-side">
          <Panel title="Your score">
            {frozen && <Note kind="wait">Scores are frozen because round 2 has opened.</Note>}
            <Stack component="form" onSubmit={save}>
              {x.criteria.map((c) => (
                <div className="score" key={c.id}>
                  <label htmlFor={`score-${c.id}`}>{c.label} <span className="muted small">out of {c.max}</span></label>
                  <Slider min={0} max={c.max} step={0.5} label={null} disabled={frozen} thumbLabel={`${c.label} slider`} value={Number(scores[c.id]) || 0} onChange={(v) => set(c.id, String(v))} />
                  <TextInput id={`score-${c.id}`} size="sm" type="number" required min={0} max={c.max} step={0.5} disabled={frozen} value={scores[c.id] ?? ''} onChange={(e) => set(c.id, e.target.value)} />
                </div>
              ))}
              <div className="total nums"><span>Total</span><b>{total}</b><span className="muted">of {max}</span></div>
              <Textarea label="Notes for the organisers (optional)" maxLength={2000} disabled={frozen} value={comment} onChange={(e) => { setSaved(false); setComment(e.target.value) }} />
              <ErrorNote error={error} />
              {saved && <Note kind="good">Score saved.{!next && list.data ? ' That was the last one. Thank you!' : ''}</Note>}
              {saved && next
                ? <LinkButton href={`#/review/${next.teamId}`} rightSection={<IconArrowRight size={18} />}>Next: {next.teamName}</LinkButton>
                : <Button type="submit" disabled={busy || frozen}>{busy ? 'Saving…' : 'Save score'}</Button>}
            </Stack>
          </Panel>
        </div>
      </div>
    </>
  )
}
