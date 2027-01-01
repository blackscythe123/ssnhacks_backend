import { Hono } from 'hono'
import { PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { z } from 'zod'
import type { AppEnv } from '../lib/auth.js'
import { config } from '../config.js'
import { ddb, key } from '../lib/db.js'
import { body, fail, randomId } from '../lib/http.js'
import { get, getSettings, put, round1IsOpen, listProblemStatements, type Hold, type ProblemStatement, type Submission, type Team } from '../lib/model.js'
import { checkPdf } from '../lib/pdf.js'
import { RECEIPT_GRACE_MS } from '../lib/round2.js'
import { signToken } from '../lib/sign.js'
import { storage } from '../lib/storage.js'

const text = (max: number) => z.string().trim().min(1).max(max)
const member = z.object({
  name: text(80),
  email: z.string().trim().toLowerCase().email().max(120),
  phone: z.string().trim().regex(/^\+?[0-9 ]{10,15}$/, 'phone must be 10-15 digits'),
  college: text(120),
  year: text(20),
})
const teamBody = z.object({ name: text(60), members: z.array(member).min(1) })

export const YOUTUBE_OR_DRIVE = /^https:\/\/(www\.)?(youtube\.com\/(watch\?v=|shorts\/)|youtu\.be\/|drive\.google\.com\/)[^\s]+$/
export const GITHUB_REPO = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/
const submissionBody = z.object({
  problemStatementId: text(40),
  videoUrl: z.string().trim().regex(YOUTUBE_OR_DRIVE, 'video must be a YouTube or Google Drive link'),
  repoUrl: z.string().trim().regex(GITHUB_REPO, 'repo must be a github.com/<owner>/<repo> link'),
  pptKey: z.string().trim().min(1),
  deployedUrl: z.union([z.literal(''), z.string().trim().url().startsWith('https://', 'live URL must use https')]).optional(),
})

export const participant = new Hono<AppEnv>()

participant.get('/me', async (c) => {
  const user = c.get('user')
  if (user.roles.some((r) => r !== 'participant')) {
    await put({ PK: `USER#${user.sub}`, SK: 'META' }, 'user', { sub: user.sub, email: user.email, roles: user.roles })
  }
  const [team, submission, hold, settings] = await Promise.all([
    get<Team>(key.team(user.sub)),
    get<Submission>(key.submission(user.sub)),
    get<Hold>(key.hold(user.sub)),
    getSettings(),
  ])
  return c.json({
    now: Date.now(), // phones can have a wrong clock; the pay timer follows this one
    user,
    team: team ?? null,
    submission: submission ?? null,
    hold: hold ? { holdId: hold.holdId, psId: hold.psId, state: hold.state, expiresAt: hold.expiresAt, closesAt: hold.expiresAt + RECEIPT_GRACE_MS, paymentId: hold.paymentId, receiptRequest: hold.receiptRequest } : null,
    settings: {
      round1Open: round1IsOpen(settings),
      round1Deadline: settings.round1Deadline,
      round2Open: settings.round2Open,
      holdMinutes: settings.holdMinutes,
      feeAmount: settings.feeAmount,
      paymentLink: settings.paymentLink,
      maxTeamSize: settings.maxTeamSize,
    },
  })
})

participant.get('/problem-statements', async (c) => {
  const list = await listProblemStatements()
  return c.json(list.sort((a, b) => a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title)))
})

participant.post('/teams', async (c) => {
  const user = c.get('user')
  const settings = await getSettings()
  if (!round1IsOpen(settings)) fail(410, 'Registration is closed')
  const b = await body(c.req, teamBody)
  if (b.members.length > settings.maxTeamSize) fail(422, `A team can have at most ${settings.maxTeamSize} members`)
  const team: Team = {
    teamId: user.sub, name: b.name, leaderEmail: user.email, members: b.members,
    round1Result: 'pending', round2: 'none', createdAt: new Date().toISOString(),
  }
  try {
    await ddb.send(new PutCommand({
      TableName: config.tableName,
      Item: { ...key.team(user.sub), type: 'team', ...team },
      ConditionExpression: 'attribute_not_exists(PK)',
    }))
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') fail(409, 'You already have a team')
    throw e
  }
  return c.json(team, 201)
})

participant.patch('/teams/me', async (c) => {
  const user = c.get('user')
  const settings = await getSettings()
  if (!round1IsOpen(settings)) fail(410, 'Round 1 is closed; team details are locked')
  const b = await body(c.req, teamBody)
  if (b.members.length > settings.maxTeamSize) fail(422, `A team can have at most ${settings.maxTeamSize} members`)
  try {
    const r = await ddb.send(new UpdateCommand({
      TableName: config.tableName, Key: key.team(user.sub),
      UpdateExpression: 'SET #name = :n, members = :m',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeNames: { '#name': 'name' },
      ExpressionAttributeValues: { ':n': b.name, ':m': b.members },
      ReturnValues: 'ALL_NEW',
    }))
    const { PK: _p, SK: _s, type: _t, ...team } = r.Attributes!
    return c.json(team)
  } catch (e) {
    if ((e as { name?: string }).name === 'ConditionalCheckFailedException') fail(404, 'Create your team first')
    throw e
  }
})

participant.post('/submissions/ppt-upload-url', async (c) => {
  const user = c.get('user')
  if (!(await get<Team>(key.team(user.sub)))) fail(404, 'Create your team first')
  if (!round1IsOpen(await getSettings())) fail(410, 'Round 1 is closed')
  const k = `ppt/${user.sub.replace(/[^A-Za-z0-9_-]/g, '')}/${randomId()}.pdf`
  return c.json({ key: k, uploadUrl: await storage.uploadUrl(k), method: 'PUT', contentType: 'application/pdf', maxBytes: 10 * 1024 * 1024 })
})

participant.put('/submissions/me', async (c) => {
  const user = c.get('user')
  const team = await get<Team>(key.team(user.sub))
  if (!team) fail(404, 'Create your team first')
  if (!round1IsOpen(await getSettings())) fail(410, 'Round 1 is closed')
  const b = await body(c.req, submissionBody)
  if (!(await get<ProblemStatement>(key.ps(b.problemStatementId)))) fail(422, 'problemStatementId: unknown problem statement')
  if (!b.pptKey.startsWith(`ppt/${user.sub.replace(/[^A-Za-z0-9_-]/g, '')}/`)) fail(403, 'pptKey: not your upload')
  const problem = checkPdf(await storage.read(b.pptKey))
  if (problem === 'missing') fail(422, 'pptKey: upload the PPT first')
  if (problem === 'too_large') fail(422, 'pptKey: PPT must be 10 MB or less')
  if (problem === 'not_pdf') fail(422, 'pptKey: PPT must be a PDF file')
  const sub: Submission = { teamId: user.sub, ...b, deployedUrl: b.deployedUrl || undefined, updatedAt: new Date().toISOString() }
  await put(key.submission(user.sub), 'submission', sub)
  return c.json(sub)
})

participant.get('/submissions/me', async (c) => {
  const sub = await get<Submission>(key.submission(c.get('user').sub))
  if (!sub) fail(404, 'No submission yet')
  return c.json({ ...sub, pptUrl: await storage.downloadUrl(sub!.pptKey) })
})

participant.get('/me/ticket', async (c) => {
  const team = await get<Team>(key.team(c.get('user').sub))
  if (team?.round2 !== 'confirmed') fail(404, 'Your ticket appears once your round 2 payment is verified')
  return c.json({ teamId: team!.teamId, teamName: team!.name, token: signToken({ t: team!.teamId, k: 'ticket' }) })
})
