import { describe, expect, it } from 'vitest'
import { assignReviewers, normalize } from '../src/lib/normalize.js'
import { checkPdf, receiptFlags } from '../src/lib/pdf.js'
import { signToken, verifyToken } from '../src/lib/sign.js'

describe('normalize', () => {
  it('a_harsh_judge_and_a_generous_judge_count_the_same', () => {
    // Judge H scores low, judge G scores high, but both rank X above Y.
    const r = normalize([
      { teamId: 'X', reviewer: 'H', total: 4 }, { teamId: 'Y', reviewer: 'H', total: 2 },
      { teamId: 'X', reviewer: 'G', total: 10 }, { teamId: 'Y', reviewer: 'G', total: 8 },
    ])
    expect(r.map((x) => x.teamId)).toEqual(['X', 'Y'])
    expect(r[0]!.normalized).toBeCloseTo(1)
    expect(r[1]!.normalized).toBeCloseTo(-1)
  })
  it('a_judge_who_gives_everyone_the_same_score_adds_nothing', () => {
    const r = normalize([{ teamId: 'X', reviewer: 'A', total: 7 }, { teamId: 'Y', reviewer: 'A', total: 7 }])
    expect(r.every((x) => x.normalized === 0)).toBe(true)
  })
})

describe('assignReviewers', () => {
  it('each_team_gets_distinct_reviewers_and_loads_stay_even', () => {
    const plan = assignReviewers(['a', 'b', 'c', 'd', 'e', 'f'], ['r1', 'r2', 'r3'], 2)
    for (const rs of plan.values()) expect(new Set(rs).size).toBe(2)
    const load = new Map<string, number>()
    for (const rs of plan.values()) for (const r of rs) load.set(r, (load.get(r) ?? 0) + 1)
    expect([...load.values()]).toEqual([4, 4, 4])
  })
  it('never_asks_for_more_reviewers_than_exist', () => {
    expect(assignReviewers(['a'], ['r1'], 3).get('a')).toEqual(['r1'])
  })
})

describe('receipts', () => {
  const enc = (s: string) => new TextEncoder().encode(s)
  it('a_pdf_is_recognised_by_its_bytes_not_its_name', () => {
    expect(checkPdf({ size: 10, bytes: enc('%PDF-1.7 ...') })).toBeNull()
    expect(checkPdf({ size: 10, bytes: enc('\x89PNG....') })).toBe('not_pdf')
    expect(checkPdf({ size: 11 * 1024 * 1024, bytes: new Uint8Array() })).toBe('too_large')
    expect(checkPdf(null)).toBe('missing')
  })
  it('flags_find_the_payment_id_and_amount_in_indian_formats', () => {
    const text = 'Payment ID: pay_N1x 2Ab\nAmount Paid ₹1,500.00'
    expect(receiptFlags(text, 'pay_N1x2Ab', 1500)).toEqual({ noText: false, paymentIdNotFound: false, amountNotFound: false })
    expect(receiptFlags(text, 'pay_OTHER1', 500).paymentIdNotFound).toBe(true)
    expect(receiptFlags(text, 'pay_N1x2Ab', 500).amountNotFound).toBe(true)
  })
})

describe('signed tokens', () => {
  it('expired_tokens_are_refused', () => {
    expect(verifyToken(signToken({ a: 1, exp: Date.now() - 1 }))).toBeNull()
    expect(verifyToken(signToken({ a: 1, exp: Date.now() + 60_000 }))).toMatchObject({ a: 1 })
  })
  it('garbage_is_refused', () => {
    expect(verifyToken('nope')).toBeNull()
    expect(verifyToken('a.b.c')).toBeNull()
  })
})
