import { TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import { config } from '../config.js'
import { HTTPException } from 'hono/http-exception'
import { ddb, key } from './db.js'
import { failedIndex, fail, isCancelled, isConflict, randomId } from './http.js'
import { get, scanType, type Hold, type ReceiptFlagsLike } from './model.js'

type Items = NonNullable<TransactWriteCommandInput['TransactItems']>
const T = () => config.tableName
/** All or nothing. In a rush many teams change the same slot count at once, and AWS cancels some: those wait a moment and go again. */
async function tx(items: Items) {
  for (let n = 0; n < 12; n++) {
    try { return await ddb.send(new TransactWriteCommand({ TransactItems: items })) } catch (e) {
      if (!isConflict(e)) throw e
      await new Promise((r) => setTimeout(r, Math.random() * Math.min(500, 30 * 2 ** n)))
    }
  }
  return fail(503, 'Too many people are doing this right now. Please try again')
}

/** After the timer ends the slot stays theirs this long, so a team that has paid can still send its receipt. */
export const RECEIPT_GRACE_MS = 5 * 60_000

const psTake = (psId: string): Items[number] => ({
  Update: {
    TableName: T(), Key: key.ps(psId),
    UpdateExpression: 'SET taken = taken + :one', ConditionExpression: 'attribute_exists(PK) AND taken < #cap', ExpressionAttributeNames: { '#cap': 'capacity' },
    ExpressionAttributeValues: { ':one': 1 },
  },
})
const putPayment = (teamId: string, paymentId: string, now: number): Items[number] => ({
  Put: {
    TableName: T(), Item: { ...key.payment(normalPaymentId(paymentId)), type: 'payment', teamId, paymentId, at: new Date(now).toISOString() },
    ConditionExpression: 'attribute_not_exists(PK)',
  },
})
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
  await releaseOwnExpiredHold(teamId, now)
  const hold: Hold = { teamId, holdId: randomId(), psId, state: 'held', expiresAt: now + minutes * 60_000, createdAt: new Date(now).toISOString() }
  try {
    await tx([
      psTake(psId),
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

/** False when someone else released or confirmed it first, or the row is busy (the next minute's run gets it). */
async function releaseHold(h: Hold, cutoff: number) {
  try {
    await tx([
      {
        Delete: {
          TableName: T(), Key: key.hold(h.teamId),
          ConditionExpression: '#state = :held AND holdId = :id AND expiresAt < :now',
          ExpressionAttributeNames: { '#state': 'state' },
          ExpressionAttributeValues: { ':held': 'held', ':id': h.holdId, ':now': cutoff },
        },
      },
      psDecrement(h.psId),
      setTeamRound2(h.teamId, 'released', {}, ['round2Ps']),
    ])
    return true
  } catch (e) {
    if (isCancelled(e) || e instanceof HTTPException) return false
    throw e
  }
}

/** Frees slots whose hold ran out without a confirmed payment. Runs every minute. Reads the whole table, so never call it from a team's request. */
export async function releaseExpiredHolds(at = Date.now()) {
  const cutoff = at - RECEIPT_GRACE_MS
  const expired = await scanType<Hold>('hold', {
    FilterExpression: '#state = :held AND expiresAt < :now',
    ExpressionAttributeNames: { '#state': 'state' },
    ExpressionAttributeValues: { ':held': 'held', ':now': cutoff },
  })
  let released = 0
  for (const h of expired) if (await releaseHold(h, cutoff)) released++
  return released
}

async function releaseOwnExpiredHold(teamId: string, now: number) {
  const h = await get<Hold>(key.hold(teamId))
  if (h?.state === 'held' && h.expiresAt < now - RECEIPT_GRACE_MS) await releaseHold(h, now - RECEIPT_GRACE_MS)
}

export const normalPaymentId = (id: string) => id.replace(/\s+/g, '').toLowerCase()

type Receipt = { text: string; flags: ReceiptFlagsLike }
const USED = 'This payment ID has already been used by another team'

export async function confirmPayment(
  teamId: string, holdId: string, paymentId: string, receiptKey: string,
  receipt: Receipt, now = Date.now(),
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
            ':pending': 'pending', ':held': 'held', ':id': holdId, ':now': now - RECEIPT_GRACE_MS, ':pid': paymentId, ':rk': receiptKey,
            ':txt': receipt.text.slice(0, 4000), ':f': receipt.flags, ':at': new Date(now).toISOString(),
          },
        },
      },
      putPayment(teamId, paymentId, now),
      setTeamRound2(teamId, 'pending_verification'),
    ])
  } catch (e) {
    if (!isCancelled(e)) throw e
    if (failedIndex(e) === 1) fail(409, USED)
    fail(410, 'Your slot was released. If you have paid, do not pay again: reload this page and tick "I have already paid"')
  }
}

/**
 * A team that paid but lost its slot (time ran out, or a rejected receipt) goes straight to the volunteers.
 * It takes a free slot in the same step, so a problem statement is never oversold.
 */
export async function placeLatePayment(teamId: string, psId: string, paymentId: string, receiptKey: string, receipt: Receipt, now = Date.now()) {
  await releaseOwnExpiredHold(teamId, now)
  const at = new Date(now).toISOString()
  const hold: Hold = {
    teamId, holdId: randomId(), psId, state: 'pending', expiresAt: now, createdAt: at, submittedAt: at, late: true,
    paymentId, receiptKey, receiptText: receipt.text.slice(0, 4000), flags: receipt.flags,
  }
  try {
    await tx([
      psTake(psId),
      { Put: { TableName: T(), Item: { ...key.hold(teamId), type: 'hold', ...hold }, ConditionExpression: 'attribute_not_exists(PK)' } },
      putPayment(teamId, paymentId, now),
      {
        Update: {
          TableName: T(), Key: key.team(teamId),
          UpdateExpression: 'SET round2 = :pend, round2Ps = :ps REMOVE rejectionReason',
          ConditionExpression: 'round1Result = :sel AND round2 IN (:rej, :rel)',
          ExpressionAttributeValues: { ':pend': 'pending_verification', ':ps': psId, ':sel': 'selected', ':rej': 'rejected', ':rel': 'released' },
        },
      },
    ])
  } catch (e) {
    if (!isCancelled(e)) throw e
    const i = failedIndex(e)
    if (i === 0) fail(409, 'No slots left for this problem statement. Pick another one, or contact the organisers')
    if (i === 1) fail(409, 'You already have a slot')
    if (i === 2) fail(409, USED)
    fail(403, 'This is only for teams that had a slot and lost it')
  }
}

/** The slot and the payment ID stay with the team while it finds a better receipt. */
export async function requestReceipt(teamId: string, reason: string) {
  try {
    await tx([
      {
        Update: {
          TableName: T(), Key: key.hold(teamId), UpdateExpression: 'SET #state = :n, receiptRequest = :r',
          ConditionExpression: '#state = :p', ExpressionAttributeNames: { '#state': 'state' },
          ExpressionAttributeValues: { ':n': 'receipt_needed', ':r': reason, ':p': 'pending' },
        },
      },
      setTeamRound2(teamId, 'receipt_needed'),
    ])
  } catch (e) {
    if (isCancelled(e)) fail(409, 'This team is not waiting for verification')
    throw e
  }
}

export async function replaceReceipt(teamId: string, hold: Hold, paymentId: string, receiptKey: string, receipt: Receipt, now = Date.now()) {
  const old = normalPaymentId(hold.paymentId ?? '')
  const items: Items = [
    {
      Update: {
        TableName: T(), Key: key.hold(teamId),
        UpdateExpression: 'SET #state = :p, paymentId = :pid, receiptKey = :rk, receiptText = :txt, flags = :f, submittedAt = :at REMOVE receiptRequest',
        ConditionExpression: 'holdId = :id AND #state = :n AND paymentId = :old', ExpressionAttributeNames: { '#state': 'state' },
        ExpressionAttributeValues: {
          ':p': 'pending', ':n': 'receipt_needed', ':id': hold.holdId, ':old': hold.paymentId, ':pid': paymentId, ':rk': receiptKey,
          ':txt': receipt.text.slice(0, 4000), ':f': receipt.flags, ':at': new Date(now).toISOString(),
        },
      },
    },
    setTeamRound2(teamId, 'pending_verification'),
  ]
  if (normalPaymentId(paymentId) !== old) items.push(putPayment(teamId, paymentId, now), { Delete: { TableName: T(), Key: key.payment(old) } })
  try { await tx(items) } catch (e) {
    if (!isCancelled(e)) throw e
    if (failedIndex(e) === 2) fail(409, USED)
    fail(409, 'No new receipt is needed right now')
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
          TableName: T(), Key: key.hold(teamId), ConditionExpression: '#state IN (:p, :n) AND holdId = :id',
          ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':p': 'pending', ':n': 'receipt_needed', ':id': hold.holdId },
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
