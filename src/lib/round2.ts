import { TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import { config } from '../config.js'
import { ddb, key } from './db.js'
import { failedIndex, fail, isCancelled, randomId } from './http.js'
import { scanType, type Hold, type ReceiptFlagsLike } from './model.js'

type Items = NonNullable<TransactWriteCommandInput['TransactItems']>
const T = () => config.tableName
const tx = (items: Items) => ddb.send(new TransactWriteCommand({ TransactItems: items }))

const psDecrement = (psId: string): Items[number] => ({
  Update: {
    TableName: T(), Key: key.ps(psId),
    UpdateExpression: 'SET taken = taken - :one', ConditionExpression: 'taken > :zero',
    ExpressionAttributeValues: { ':one': 1, ':zero': 0 },
  },
})
const setTeamRound2 = (teamId: string, state: string, extra: Record<string, unknown> = {}, remove: string[] = []): Items[number] => {
  const names: Record<string, string> = {}
  const values: Record<string, unknown> = { ':s': state }
  const sets = ['round2 = :s']
  for (const [k, v] of Object.entries(extra)) { names[`#${k}`] = k; values[`:${k}`] = v; sets.push(`#${k} = :${k}`) }
  for (const r of remove) names[`#${r}`] = r
  return {
    Update: {
      TableName: T(), Key: key.team(teamId),
      UpdateExpression: `SET ${sets.join(', ')}${remove.length ? ` REMOVE ${remove.map((r) => `#${r}`).join(', ')}` : ''}`,
      ...(Object.keys(names).length ? { ExpressionAttributeNames: names } : {}),
      ExpressionAttributeValues: values,
    },
  }
}

/** Takes one slot of a problem statement for `minutes`. Slot count and hold change together or not at all. */
export async function placeHold(teamId: string, psId: string, minutes: number, now = Date.now()) {
  await releaseExpiredHolds(now)
  const hold: Hold = { teamId, holdId: randomId(), psId, state: 'held', expiresAt: now + minutes * 60_000, createdAt: new Date(now).toISOString() }
  try {
    await tx([
      {
        Update: {
          TableName: T(), Key: key.ps(psId),
          UpdateExpression: 'SET taken = taken + :one', ConditionExpression: 'attribute_exists(PK) AND taken < #cap', ExpressionAttributeNames: { '#cap': 'capacity' },
          ExpressionAttributeValues: { ':one': 1 },
        },
      },
      { Put: { TableName: T(), Item: { ...key.hold(teamId), type: 'hold', ...hold }, ConditionExpression: 'attribute_not_exists(PK)' } },
      {
        Update: {
          TableName: T(), Key: key.team(teamId),
          UpdateExpression: 'SET round2 = :held, round2Ps = :ps REMOVE rejectionReason',
          ConditionExpression: 'round1Result = :sel AND round2 IN (:none, :rej, :rel)',
          ExpressionAttributeValues: { ':held': 'held', ':ps': psId, ':sel': 'selected', ':none': 'none', ':rej': 'rejected', ':rel': 'released' },
        },
      },
    ])
  } catch (e) {
    if (!isCancelled(e)) throw e
    const i = failedIndex(e)
    if (i === 0) fail(409, 'No slots left for this problem statement')
    if (i === 1) fail(409, 'You already hold a slot')
    fail(403, 'Only selected teams without a slot can pick a problem statement')
  }
  return hold
}

export async function cancelHold(teamId: string, hold: Hold) {
  try {
    await tx([
      {
        Delete: {
          TableName: T(), Key: key.hold(teamId),
          ConditionExpression: '#state = :held AND holdId = :id',
          ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':held': 'held', ':id': hold.holdId },
        },
      },
      psDecrement(hold.psId),
      setTeamRound2(teamId, 'released', {}, ['round2Ps']),
    ])
  } catch (e) {
    if (isCancelled(e)) fail(409, 'This hold can no longer be cancelled')
    throw e
  }
}

/** Frees slots whose hold ran out without a confirmed payment. Safe to run any time, from many places at once. */
export async function releaseExpiredHolds(now = Date.now()) {
  const expired = await scanType<Hold>('hold', {
    FilterExpression: '#state = :held AND expiresAt < :now',
    ExpressionAttributeNames: { '#state': 'state' },
    ExpressionAttributeValues: { ':held': 'held', ':now': now },
  })
  let released = 0
  for (const h of expired) {
    try {
      await tx([
        {
          Delete: {
            TableName: T(), Key: key.hold(h.teamId),
            ConditionExpression: '#state = :held AND holdId = :id AND expiresAt < :now',
            ExpressionAttributeNames: { '#state': 'state' },
            ExpressionAttributeValues: { ':held': 'held', ':id': h.holdId, ':now': now },
          },
        },
        psDecrement(h.psId),
        setTeamRound2(h.teamId, 'released', {}, ['round2Ps']),
      ])
      released++
    } catch (e) {
      if (!isCancelled(e)) throw e // someone else released or confirmed it first
    }
  }
  return released
}

export const normalPaymentId = (id: string) => id.replace(/\s+/g, '').toLowerCase()

export async function confirmPayment(
  teamId: string, holdId: string, paymentId: string, receiptKey: string,
  receipt: { text: string; flags: ReceiptFlagsLike }, now = Date.now(),
) {
  try {
    await tx([
      {
        Update: {
          TableName: T(), Key: key.hold(teamId),
          UpdateExpression: 'SET #state = :pending, paymentId = :pid, receiptKey = :rk, receiptText = :txt, flags = :f, submittedAt = :at',
          ConditionExpression: 'holdId = :id AND #state = :held AND expiresAt >= :now',
          ExpressionAttributeNames: { '#state': 'state' },
          ExpressionAttributeValues: {
            ':pending': 'pending', ':held': 'held', ':id': holdId, ':now': now, ':pid': paymentId, ':rk': receiptKey,
            ':txt': receipt.text.slice(0, 4000), ':f': receipt.flags, ':at': new Date(now).toISOString(),
          },
        },
      },
      {
        Put: {
          TableName: T(), Item: { ...key.payment(normalPaymentId(paymentId)), type: 'payment', teamId, paymentId, at: new Date(now).toISOString() },
          ConditionExpression: 'attribute_not_exists(PK)',
        },
      },
      setTeamRound2(teamId, 'pending_verification'),
    ])
  } catch (e) {
    if (!isCancelled(e)) throw e
    if (failedIndex(e) === 1) fail(409, 'This payment ID has already been used by another team')
    fail(410, 'Your hold has expired. Pick a problem statement again')
  }
}

export async function approvePayment(teamId: string) {
  try {
    await tx([
      {
        Update: {
          TableName: T(), Key: key.hold(teamId), UpdateExpression: 'SET #state = :c',
          ConditionExpression: '#state = :p', ExpressionAttributeNames: { '#state': 'state' },
          ExpressionAttributeValues: { ':c': 'confirmed', ':p': 'pending' },
        },
      },
      setTeamRound2(teamId, 'confirmed'),
    ])
  } catch (e) {
    if (isCancelled(e)) fail(409, 'This team is not waiting for verification')
    throw e
  }
}

export async function rejectPayment(teamId: string, hold: Hold, reason: string) {
  try {
    await tx([
      {
        Delete: {
          TableName: T(), Key: key.hold(teamId), ConditionExpression: '#state = :p AND holdId = :id',
          ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':p': 'pending', ':id': hold.holdId },
        },
      },
      psDecrement(hold.psId),
      // Frees the payment ID so a genuine payment can be resubmitted after, say, an unreadable receipt.
      { Delete: { TableName: T(), Key: key.payment(normalPaymentId(hold.paymentId ?? '')) } },
      setTeamRound2(teamId, 'rejected', { rejectionReason: reason }, ['round2Ps']),
    ])
  } catch (e) {
    if (isCancelled(e)) fail(409, 'This team is not waiting for verification')
    throw e
  }
}

export { randomId }
