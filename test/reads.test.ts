import { afterEach, describe, expect, it, vi } from 'vitest'
import { ddb, key } from '../src/lib/db.js'
import { get, put, type Hold } from '../src/lib/model.js'
import { placeHold } from '../src/lib/round2.js'
import { as, call, makePdf, upload } from './helpers.js'

// The live load test found this: every visit to the slot list read the whole table, AWS refused the reads, and 102 requests failed.
const real = ddb.send.bind(ddb) as (c: unknown) => Promise<unknown>
function countScans() {
  const scans = { n: 0 }
  vi.spyOn(ddb, 'send').mockImplementation(((c: { constructor: { name: string } }) => { if (c.constructor.name === 'ScanCommand') scans.n++; return real(c) }) as never)
  return scans
}
afterEach(() => { vi.restoreAllMocks() })
const team = (id: string, round1Result = 'selected') => put(key.team(id), 'team', { teamId: id, name: id, leaderEmail: 'x@t.dev', members: [], round1Result, round2: 'none', createdAt: '' })
const ps = (id: string, capacity = 5) => put(key.ps(id), 'ps', { psId: id, title: id, domain: 'D', brief: '', capacity, taken: 0 })

describe('reads', () => {
  it('nothing_a_team_does_reads_the_whole_table', async () => {
    await team('scan1'); await ps('SCAN-1')
    await call(as('scanadmin', 'admin'), 'PUT', '/admin/settings', { round1Open: true, round2Open: true, feeAmount: 500 })
    const me = as('scan1'), scans = countScans()
    const file = async (path: string) => { const l = (await call(me, 'POST', path)).json; await upload(l.uploadUrl, makePdf('Payment ID pay_SCAN12 Rs 500.00')); return l.key }
    const ok = async (method: string, path: string, body?: unknown) => { const r = await call(me, method, path, body); expect([200, 201], `${method} ${path} ${JSON.stringify(r.json)}`).toContain(r.status); return r.json }
    await ok('GET', '/me')
    expect((await ok('GET', '/problem-statements')).map((p: { psId: string }) => p.psId)).toContain('SCAN-1')
    await ok('PUT', '/submissions/me', { problemStatementId: 'SCAN-1', videoUrl: 'https://youtu.be/x', repoUrl: 'https://github.com/a/b', pptKey: await file('/submissions/ppt-upload-url'), deployedUrl: '' })
    await ok('GET', '/round2/problem-statements')
    await ok('POST', '/round2/hold', { problemStatementId: 'SCAN-1' })
    await ok('DELETE', '/round2/hold')
    const { holdId } = await ok('POST', '/round2/hold', { problemStatementId: 'SCAN-1' })
    await ok('POST', '/round2/confirm', { holdId, paymentId: 'pay_SCAN12', receiptKey: await file('/round2/receipt-upload-url') })
    expect(scans.n).toBe(0)
  })
  it('a_staff_page_reads_the_table_at_most_once', async () => {
    const scans = countScans()
    for (const [who, path] of [[as('sr', 'reviewer'), '/review/assignments'], [as('sv', 'volunteer'), '/verify/queue'], [as('sa', 'admin'), '/admin/teams'], [as('sa', 'admin'), '/admin/results']] as const) {
      scans.n = 0
      expect((await call(who, 'GET', path)).status).toBe(200)
      expect(scans.n, path).toBeLessThanOrEqual(1)
    }
  })
  it('a_team_whose_own_hold_ran_out_can_pick_again_without_waiting_for_the_cleanup_job', async () => {
    await team('scan2'); await ps('SCAN-2', 1)
    await placeHold('scan2', 'SCAN-2', 10)
    await put(key.hold('scan2'), 'hold', { ...(await get<Hold>(key.hold('scan2')))!, expiresAt: Date.now() - 6 * 60_000 })
    await placeHold('scan2', 'SCAN-2', 10)
    expect(await get(key.ps('SCAN-2'))).toMatchObject({ taken: 1 })
  })
  it('when_the_database_is_overloaded_the_answer_is_busy_not_an_internal_error', async () => {
    vi.spyOn(ddb, 'send').mockImplementation((() => Promise.reject(Object.assign(new Error('slow down'), { name: 'ThrottlingException' }))) as never)
    const r = await call(as('scan3'), 'GET', '/me')
    expect(r.status).toBe(503)
    expect(r.json.error).toMatch(/try again/)
  })
})
