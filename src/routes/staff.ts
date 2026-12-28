import { Hono } from 'hono'
import { UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { z } from 'zod'
import { config } from '../config.js'
import { requireRole, type AppEnv } from '../lib/auth.js'
import { ddb, key } from '../lib/db.js'
import { queueEmails, type Email } from '../lib/email.js'
import { body, fail } from '../lib/http.js'
import { assignReviewers, normalize } from '../lib/normalize.js'
import {
  DEFAULT_SETTINGS, get, getSettings, put, scanType,
  type Hold, type ProblemStatement, type Review, type Settings, type Submission, type Team,
} from '../lib/model.js'
import { approvePayment, rejectPayment, releaseExpiredHolds, requestReceipt } from '../lib/round2.js'
import { verifyToken } from '../lib/sign.js'
import { storage } from '../lib/storage.js'

// ---------- reviewers ----------
export const review = new Hono<AppEnv>()
review.use('*', requireRole('reviewer'))

review.get('/assignments', async (c) => {
  const me = c.get('user').sub
  const [assigned, reviews, teams, subs, ps] = await Promise.all([
    scanType<{ teamId: string; reviewer: string }>('assign', { FilterExpression: 'reviewer = :me', ExpressionAttributeValues: { ':me': me } }),
    scanType<Review>('review', { FilterExpression: 'reviewer = :me', ExpressionAttributeValues: { ':me': me } }),
    scanType<Team>('team'), scanType<Submission>('submission'), scanType<ProblemStatement>('ps'),
  ])
  const done = new Map(reviews.map((r) => [r.teamId, r]))
  const teamName = new Map(teams.map((t) => [t.teamId, t.name]))
  const subOf = new Map(subs.map((s) => [s.teamId, s]))
  const psTitle = new Map(ps.map((p) => [p.psId, p.title]))
  return c.json(assigned.map((a) => ({
    teamId: a.teamId, teamName: teamName.get(a.teamId) ?? '?',
    problemStatement: psTitle.get(subOf.get(a.teamId)?.problemStatementId ?? '') ?? '?',
    scored: done.has(a.teamId), total: done.get(a.teamId)?.total ?? null,
  })))
})

async function assertAssigned(me: string, teamId: string, isAdmin: boolean) {
  if (isAdmin) return
  if (!(await get(key.assign(me, teamId)))) fail(403, 'This submission is not assigned to you')
}

review.get('/submissions/:teamId', async (c) => {
  const user = c.get('user')
  const teamId = c.req.param('teamId')
  await assertAssigned(user.sub, teamId, user.roles.includes('admin'))
  const [team, sub, mine, settings] = await Promise.all([
    get<Team>(key.team(teamId)), get<Submission>(key.submission(teamId)), get<Review>(key.review(teamId, user.sub)), getSettings(),
  ])
  if (!team || !sub) fail(404, 'Submission not found')
  const ps = await get<ProblemStatement>(key.ps(sub!.problemStatementId))
  return c.json({
    teamId, teamName: team!.name, problemStatement: ps ?? null,
    videoUrl: sub!.videoUrl, repoUrl: sub!.repoUrl, deployedUrl: sub!.deployedUrl ?? null,
    pptUrl: await storage.downloadUrl(sub!.pptKey), criteria: settings.criteria, myReview: mine ?? null,
  })
})

review.put('/submissions/:teamId/score', async (c) => {
  const user = c.get('user')
  const teamId = c.req.param('teamId')
  await assertAssigned(user.sub, teamId, user.roles.includes('admin'))
  const settings = await getSettings()
  if (settings.round2Open) fail(410, 'Scores are frozen')
  const b = await body(c.req, z.object({ scores: z.record(z.string(), z.number().min(0)), comment: z.string().max(2000).default('') }))
  for (const cr of settings.criteria) {
    const v = b.scores[cr.id]
    if (v == null) fail(422, `scores.${cr.id}: required`)
    if (v! > cr.max) fail(422, `scores.${cr.id}: at most ${cr.max}`)
  }
  const scores = Object.fromEntries(settings.criteria.map((cr) => [cr.id, b.scores[cr.id]!]))
  const r: Review = { teamId, reviewer: user.sub, scores, total: Object.values(scores).reduce((a, x) => a + x, 0), comment: b.comment, updatedAt: new Date().toISOString() }
  await put(key.review(teamId, user.sub), 'review', r)
  return c.json(r)
})

// ---------- admin ----------
export const admin = new Hono<AppEnv>()
admin.use('*', requireRole('admin'))

const psBody = z.object({
  psId: z.string().trim().regex(/^[A-Za-z0-9-]{1,40}$/, 'id: letters, digits and dashes'),
  title: z.string().trim().min(1).max(160), domain: z.string().trim().min(1).max(60),
  brief: z.string().trim().max(4000).default(''), capacity: z.number().int().min(0).max(1000),
})
admin.put('/problem-statements', async (c) => {
  const b = await body(c.req, psBody)
  // Keep `taken` when editing, and never let capacity drop below slots already taken.
  try {
    await ddb.send(new UpdateCommand({
      TableName: config.tableName, Key: key.ps(b.psId),
      UpdateExpression: 'SET #type = :t, psId = :id, title = :ti, #domain = :d, brief = :b, #cap = :c, taken = if_not_exists(taken, :zero)',
      ConditionExpression: 'attribute_not_exists(taken) OR taken <= :c',
      ExpressionAttributeNames: { '#type': 'type', '#domain': 'domain', '#cap': 'capacity' },
      ExpressionAttributeValues: { ':t': 'ps', ':id': b.psId, ':ti': b.title, ':d': b.domain, ':b': b.brief, ':c': b.capacity, ':zero': 0 },
    }))
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') fail(409, 'Capacity cannot go below slots already taken')
    throw e
  }
  return c.json(await get<ProblemStatement>(key.ps(b.psId)))
})

admin.get('/settings', async (c) => c.json(await getSettings()))
admin.put('/settings', async (c) => {
  const b = await body(c.req, z.object({
    round1Open: z.boolean(), round1Deadline: z.string().datetime({ offset: true }).nullable(), round2Open: z.boolean(),
    holdMinutes: z.number().int().min(1).max(120), feeAmount: z.number().int().min(0).nullable(),
    paymentLink: z.union([z.literal(''), z.string().url()]), reviewersPerTeam: z.number().int().min(1).max(10),
    maxTeamSize: z.number().int().min(1).max(10),
    criteria: z.array(z.object({ id: z.string().regex(/^[a-z0-9_]{1,20}$/), label: z.string().min(1).max(80), max: z.number().int().min(1).max(100) })).min(1).max(10),
  }).partial())
  const next: Settings = { ...DEFAULT_SETTINGS, ...(await getSettings()), ...b }
  await put(key.settings(), 'settings', next)
  return c.json(next)
})

admin.get('/teams', async (c) => {
  const [teams, subs, reviews, holds] = await Promise.all([scanType<Team>('team'), scanType<Submission>('submission'), scanType<Review>('review'), scanType<Hold>('hold')])
  const subOf = new Map(subs.map((s) => [s.teamId, s]))
  const holdOf = new Map(holds.map((h) => [h.teamId, h]))
  const count = new Map<string, number>()
  for (const r of reviews) count.set(r.teamId, (count.get(r.teamId) ?? 0) + 1)
  const rows = teams.map((t) => ({
    ...t, submitted: subOf.has(t.teamId), problemStatementId: subOf.get(t.teamId)?.problemStatementId ?? null,
    reviews: count.get(t.teamId) ?? 0, paymentId: holdOf.get(t.teamId)?.paymentId ?? null,
  })).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  if (c.req.query('format') === 'csv') {
    const cols = ['teamId', 'name', 'leaderEmail', 'members', 'submitted', 'problemStatementId', 'reviews', 'round1Result', 'round2', 'round2Ps', 'paymentId', 'checkedInAt'] as const
    const cell = (v: unknown) => `"${String(Array.isArray(v) ? v.map((m) => `${m.name} <${m.email}>`).join('; ') : v ?? '').replace(/"/g, '""')}"`
    const csv = [cols.join(','), ...rows.map((r) => cols.map((k) => cell(r[k])).join(','))].join('\n')
    return c.body(csv, 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="teams.csv"' })
  }
  return c.json(rows)
})

admin.get('/reviewers', async (c) => {
  const users = await scanType<{ sub: string; email: string; roles: string[] }>('user')
  return c.json(users.filter((u) => u.roles.includes('reviewer')))
})

admin.post('/review/assign', async (c) => {
  const { reviewers: chosen } = await body(c.req, z.object({ reviewers: z.array(z.string()).optional() }))
  const settings = await getSettings()
  const users = await scanType<{ sub: string; roles: string[] }>('user')
  const reviewers = chosen ?? users.filter((u) => u.roles.includes('reviewer')).map((u) => u.sub)
  if (!reviewers.length) fail(409, 'No reviewers yet. Reviewers appear here after they sign in once')
  const [subs, existing] = await Promise.all([scanType<Submission>('submission'), scanType<{ teamId: string; reviewer: string }>('assign')])
  const already = new Set(existing.map((a) => a.teamId))
  const todo = subs.map((s) => s.teamId).filter((t) => !already.has(t)).sort()
  const plan = assignReviewers(todo, reviewers, settings.reviewersPerTeam)
  for (const [teamId, rs] of plan) for (const r of rs) await put(key.assign(r, teamId), 'assign', { teamId, reviewer: r })
  return c.json({ assignedTeams: plan.size, reviewers: reviewers.length, perTeam: Math.min(settings.reviewersPerTeam, reviewers.length) })
})

admin.get('/results', async (c) => {
  const [reviews, teams] = await Promise.all([scanType<Review>('review'), scanType<Team>('team')])
  const byId = new Map(teams.map((t) => [t.teamId, t]))
  return c.json(normalize(reviews.map((r) => ({ teamId: r.teamId, reviewer: r.reviewer, total: r.total })))
    .map((r, i) => ({ rank: i + 1, ...r, teamName: byId.get(r.teamId)?.name ?? '?', round1Result: byId.get(r.teamId)?.round1Result ?? 'pending' })))
})

admin.post('/results/select', async (c) => {
  const { count, notify } = await body(c.req, z.object({ count: z.number().int().min(1).max(500), notify: z.boolean().default(false) }))
  const [reviews, teams] = await Promise.all([scanType<Review>('review'), scanType<Team>('team')])
  const ranked = normalize(reviews.map((r) => ({ teamId: r.teamId, reviewer: r.reviewer, total: r.total })))
  const top = new Set(ranked.slice(0, count).map((r) => r.teamId))
  const scored = new Set(ranked.map((r) => r.teamId))
  let selected = 0
  const emails: Email[] = []
  for (const t of teams) {
    if (!scored.has(t.teamId)) continue
    const result = top.has(t.teamId) ? 'selected' : 'not_selected'
    if (result === 'selected') selected++
    await ddb.send(new UpdateCommand({ TableName: config.tableName, Key: key.team(t.teamId), UpdateExpression: 'SET round1Result = :r', ExpressionAttributeValues: { ':r': result } }))
    if (notify) {
      emails.push(result === 'selected'
        ? { to: t.leaderEmail, subject: 'SSN Hacks: you are through to round 2', text: `Congratulations, ${t.name}! Sign in to the dashboard to pick your problem statement and pay the fee.` }
        : { to: t.leaderEmail, subject: 'SSN Hacks: round 1 result', text: `Thank you for taking part, ${t.name}. Your team was not selected for round 2 this time.` })
    }
  }
  await queueEmails(emails)
  return c.json({ selected, notSelected: scored.size - selected })
})

// ---------- volunteers ----------
export const verify = new Hono<AppEnv>()
verify.use('*', requireRole('volunteer'))

verify.get('/queue', async (c) => {
  await releaseExpiredHolds()
  const [holds, teams, ps] = await Promise.all([scanType<Hold>('hold'), scanType<Team>('team'), scanType<ProblemStatement>('ps')])
  const teamOf = new Map(teams.map((t) => [t.teamId, t]))
  const psOf = new Map(ps.map((p) => [p.psId, p.title]))
  const status = c.req.query('status') ?? 'pending'
  return c.json(holds.filter((h) => status === 'all' || h.state === status)
    .sort((a, b) => (a.submittedAt ?? a.createdAt).localeCompare(b.submittedAt ?? b.createdAt))
    .map((h) => ({ teamId: h.teamId, teamName: teamOf.get(h.teamId)?.name ?? '?', problemStatement: psOf.get(h.psId) ?? h.psId, state: h.state, paymentId: h.paymentId ?? null, submittedAt: h.submittedAt ?? null, flags: h.flags ?? null, late: !!h.late, receiptRequest: h.receiptRequest ?? null })))
})

verify.get('/:teamId', async (c) => {
  const teamId = c.req.param('teamId')
  const [hold, team] = await Promise.all([get<Hold>(key.hold(teamId)), get<Team>(key.team(teamId))])
  if (!hold || !team) fail(404, 'Not found')
  const ps = await get<ProblemStatement>(key.ps(hold!.psId))
  return c.json({
    teamId, teamName: team!.name, leaderEmail: team!.leaderEmail, members: team!.members, problemStatement: ps?.title ?? hold!.psId,
    state: hold!.state, paymentId: hold!.paymentId ?? null, submittedAt: hold!.submittedAt ?? null, flags: hold!.flags ?? null,
    late: !!hold!.late, receiptRequest: hold!.receiptRequest ?? null,
    receiptText: hold!.receiptText ?? '', receiptUrl: hold!.receiptKey ? await storage.downloadUrl(hold!.receiptKey) : null,
    feeAmount: (await getSettings()).feeAmount,
  })
})

verify.post('/:teamId/approve', async (c) => {
  const teamId = c.req.param('teamId')
  await approvePayment(teamId)
  const team = await get<Team>(key.team(teamId))
  if (team) await queueEmails([{ to: team.leaderEmail, subject: 'SSN Hacks: payment verified, your ticket is ready', text: `Hi ${team.name}, your payment is verified and your slot is confirmed. Open the dashboard to see your QR ticket for check-in.` }])
  return c.json({ ok: true })
})

verify.post('/:teamId/request-receipt', async (c) => {
  const teamId = c.req.param('teamId')
  const { reason } = await body(c.req, z.object({ reason: z.string().trim().min(3).max(500) }))
  await requestReceipt(teamId, reason)
  const team = await get<Team>(key.team(teamId))
  if (team) await queueEmails([{ to: team.leaderEmail, subject: 'SSN Hacks: please send a new receipt', text: `Hi ${team.name}, we need a new receipt for your payment: ${reason}. Your slot is safe and you do not need to pay again. Open Round 2 on the dashboard and upload the new PDF.` }])
  return c.json({ ok: true })
})

verify.post('/:teamId/reject', async (c) => {
  const teamId = c.req.param('teamId')
  const { reason } = await body(c.req, z.object({ reason: z.string().trim().min(3).max(500) }))
  const hold = await get<Hold>(key.hold(teamId))
  if (!hold) fail(404, 'Not found')
  await rejectPayment(teamId, hold!, reason)
  const team = await get<Team>(key.team(teamId))
  if (team) await queueEmails([{ to: team.leaderEmail, subject: 'SSN Hacks: payment could not be verified', text: `Hi ${team.name}, we could not verify your payment: ${reason}. Your slot was released. If you have already paid, do not pay again: open Round 2 on the dashboard, tick "I have already paid" and send your payment ID and receipt.` }])
  return c.json({ ok: true })
})

export const checkin = new Hono<AppEnv>()
checkin.use('*', requireRole('volunteer'))
checkin.post('/', async (c) => {
  const { qrToken } = await body(c.req, z.object({ qrToken: z.string().min(10).max(2000) }))
  const data = verifyToken<{ t: string; k: string }>(qrToken)
  if (!data || data.k !== 'ticket') fail(422, 'Not a valid SSN Hacks ticket')
  const team = await get<Team>(key.team(data!.t))
  if (!team) fail(404, 'Team not found')
  if (team!.round2 !== 'confirmed') fail(409, `${team!.name} does not have a confirmed slot`)
  if (team!.checkedInAt) return c.json({ ok: true, already: true, teamName: team!.name, members: team!.members.map((m) => m.name), checkedInAt: team!.checkedInAt })
  const at = new Date().toISOString()
  try {
    await ddb.send(new UpdateCommand({
      TableName: config.tableName, Key: key.team(team!.teamId), UpdateExpression: 'SET checkedInAt = :at',
      ConditionExpression: 'attribute_not_exists(checkedInAt)', ExpressionAttributeValues: { ':at': at },
    }))
  } catch (e) {
    if ((e as { name?: string }).name !== 'ConditionalCheckFailedException') throw e
    const again = await get<Team>(key.team(team!.teamId))
    return c.json({ ok: true, already: true, teamName: team!.name, members: team!.members.map((m) => m.name), checkedInAt: again?.checkedInAt })
  }
  return c.json({ ok: true, already: false, teamName: team!.name, members: team!.members.map((m) => m.name), checkedInAt: at })
})
