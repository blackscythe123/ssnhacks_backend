import { GetCommand, PutCommand, QueryCommand, ScanCommand, type ScanCommandInput } from '@aws-sdk/lib-dynamodb'
import { config } from '../config.js'
import { ddb, key } from './db.js'

export interface Member { name: string; email: string; phone: string; college: string; year: string }
export type Round1Result = 'pending' | 'selected' | 'not_selected'
export type Round2State = 'none' | 'held' | 'pending_verification' | 'receipt_needed' | 'confirmed' | 'rejected' | 'released'

export interface Team {
  teamId: string
  name: string
  leaderEmail: string
  members: Member[]
  round1Result: Round1Result
  round2: Round2State
  round2Ps?: string
  rejectionReason?: string
  checkedInAt?: string
  createdAt: string
}
export interface Submission { teamId: string; problemStatementId: string; videoUrl: string; repoUrl: string; pptKey: string; deployedUrl?: string; updatedAt: string }
export interface ProblemStatement { psId: string; title: string; domain: string; brief: string; capacity: number; taken: number }
export interface Review { teamId: string; reviewer: string; scores: Record<string, number>; total: number; comment: string; updatedAt: string }
export interface Hold {
  teamId: string; holdId: string; psId: string; state: 'held' | 'pending' | 'receipt_needed' | 'confirmed'; expiresAt: number; createdAt: string
  paymentId?: string; receiptKey?: string; receiptText?: string
  flags?: { noText: boolean; paymentIdNotFound: boolean; amountNotFound: boolean }
  submittedAt?: string
  /** Why a volunteer asked for a new receipt. Set only while waiting for it. */
  receiptRequest?: string
  /** Paid, but sent the receipt after losing the slot. */
  late?: boolean
}
export interface ReceiptFlagsLike { noText: boolean; paymentIdNotFound: boolean; amountNotFound: boolean }
export interface Criterion { id: string; label: string; max: number }
export interface Settings {
  round1Open: boolean
  round1Deadline: string | null
  round2Open: boolean
  holdMinutes: number
  feeAmount: number | null
  paymentLink: string
  reviewersPerTeam: number
  maxTeamSize: number
  criteria: Criterion[]
}

export const DEFAULT_SETTINGS: Settings = {
  round1Open: true,
  round1Deadline: null,
  round2Open: false,
  holdMinutes: 10,
  feeAmount: null,
  paymentLink: '',
  reviewersPerTeam: 2,
  maxTeamSize: 4,
  criteria: [
    { id: 'idea', label: 'Idea and problem fit', max: 10 },
    { id: 'build', label: 'Working build / demo', max: 10 },
    { id: 'tech', label: 'Technical depth', max: 10 },
    { id: 'pitch', label: 'Clarity of video and PPT', max: 10 },
  ],
}

const T = () => config.tableName
const strip = <X extends Record<string, unknown>>(item: X | undefined) => {
  if (!item) return undefined
  const { PK: _pk, SK: _sk, type: _t, ...rest } = item
  return rest
}

export async function get<X>(k: { PK: string; SK: string }): Promise<X | undefined> {
  const r = await ddb.send(new GetCommand({ TableName: T(), Key: k, ConsistentRead: true }))
  return strip(r.Item) as X | undefined
}

export async function put(k: { PK: string; SK: string }, type: string, item: object) {
  await ddb.send(new PutCommand({ TableName: T(), Item: { ...k, type, ...item } }))
}

/** Reads every item of a type. Fine at this event's size (hundreds to low thousands of items). */
export async function scanType<X>(type: string, extra: Partial<ScanCommandInput> = {}): Promise<X[]> {
  const out: X[] = []
  let start: Record<string, unknown> | undefined
  do {
    const r = await ddb.send(
      new ScanCommand({
        TableName: T(),
        FilterExpression: extra.FilterExpression ? `#type = :type AND (${extra.FilterExpression})` : '#type = :type',
        ExpressionAttributeNames: { '#type': 'type', ...extra.ExpressionAttributeNames },
        ExpressionAttributeValues: { ':type': type, ...extra.ExpressionAttributeValues },
        ExclusiveStartKey: start,
        ConsistentRead: true,
      }),
    )
    for (const i of r.Items ?? []) out.push(strip(i) as X)
    start = r.LastEvaluatedKey
  } while (start)
  return out
}

interface Types { team: Team; submission: Submission; review: Review; hold: Hold; user: { sub: string; email: string; roles: string[] }; assign: { teamId: string; reviewer: string } }
/** Several lists from one pass over the table. */
export async function scanTypes<K extends keyof Types>(...types: K[]): Promise<{ [P in K]: Types[P][] }> {
  const out = Object.fromEntries(types.map((t) => [t, []])) as unknown as { [P in K]: Types[P][] }
  let start: Record<string, unknown> | undefined
  do {
    const r = await ddb.send(new ScanCommand({
      TableName: T(), ConsistentRead: true, ExclusiveStartKey: start,
      FilterExpression: `#type IN (${types.map((_, i) => `:t${i}`).join(', ')})`, ExpressionAttributeNames: { '#type': 'type' },
      ExpressionAttributeValues: Object.fromEntries(types.map((t, i) => [`:t${i}`, t])),
    }))
    for (const i of r.Items ?? []) out[i.type as K].push(strip(i) as never)
    start = r.LastEvaluatedKey
  } while (start)
  return out
}

/** Every item under one key. Cheap: reads only those items. */
async function list<X>(PK: string): Promise<X[]> {
  const out: X[] = []
  let start: Record<string, unknown> | undefined
  do {
    const r = await ddb.send(new QueryCommand({ TableName: T(), KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': PK }, ConsistentRead: true, ExclusiveStartKey: start }))
    for (const i of r.Items ?? []) out.push(strip(i) as X)
    start = r.LastEvaluatedKey
  } while (start)
  return out
}
export const listProblemStatements = () => list<ProblemStatement>('PS')

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await get<Partial<Settings>>(key.settings())) }
}

export const round1IsOpen = (s: Settings, now = Date.now()) =>
  s.round1Open && (!s.round1Deadline || now <= Date.parse(s.round1Deadline))
