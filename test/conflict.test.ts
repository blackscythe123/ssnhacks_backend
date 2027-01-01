import { afterEach, describe, expect, it, vi } from 'vitest'
import { ddb, key } from '../src/lib/db.js'
import { get, put, type Hold, type Team } from '../src/lib/model.js'
import { approvePayment, cancelHold, confirmPayment, placeHold } from '../src/lib/round2.js'

// AWS cancels one of two transactions that touch the same row at the same instant. DynamoDB Local never does,
// so the live load test found this: a selected team was told it was not selected.
const conflict = () => Object.assign(new Error('cancelled'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'TransactionConflict' }, { Code: 'None' }, { Code: 'None' }] })
const real = ddb.send.bind(ddb) as (c: unknown) => Promise<unknown>
function conflictTimes(n: number) {
  let left = n
  vi.spyOn(ddb, 'send').mockImplementation(((c: { constructor: { name: string } }) =>
    c.constructor.name === 'TransactWriteCommand' && left-- > 0 ? Promise.reject(conflict()) : real(c)) as never)
}
const team = (id: string) => put(key.team(id), 'team', { teamId: id, name: id, leaderEmail: 'x@t.dev', members: [], round1Result: 'selected', round2: 'none', createdAt: '' })
const ps = (id: string) => put(key.ps(id), 'ps', { psId: id, title: id, domain: '', brief: '', capacity: 1, taken: 0 })
const receipt = { text: 'r', flags: { noText: false, paymentIdNotFound: false, amountNotFound: false } }
afterEach(() => { vi.restoreAllMocks() })

describe('two people at the same instant', () => {
  it('a_clash_is_tried_again_and_the_team_still_gets_its_slot_and_keeps_its_payment', async () => {
    await team('clash1'); await ps('CLASH-1')
    conflictTimes(3)
    const hold = await placeHold('clash1', 'CLASH-1', 10)
    conflictTimes(3)
    await confirmPayment('clash1', hold.holdId, 'pay_CLASH1', 'k', receipt)
    conflictTimes(3)
    await approvePayment('clash1')
    expect((await get<Team>(key.team('clash1')))!.round2).toBe('confirmed')
    expect(await get(key.ps('CLASH-1'))).toMatchObject({ taken: 1 })
  })
  it('a_clash_that_never_ends_says_busy_and_never_gives_a_wrong_reason', async () => {
    await team('clash2'); await ps('CLASH-2')
    const hold = await placeHold('clash2', 'CLASH-2', 10)
    conflictTimes(1000)
    for (const act of [() => placeHold('clash2', 'CLASH-2', 10), () => confirmPayment('clash2', hold.holdId, 'pay_CLASH2', 'k', receipt), () => approvePayment('clash2'), () => cancelHold('clash2', hold)])
      await expect(act()).rejects.toMatchObject({ status: 503, message: expect.stringContaining('try again') })
    expect(await get<Hold>(key.hold('clash2'))).toMatchObject({ state: 'held' })
  }, 40_000)
})
