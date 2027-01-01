import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JS module
import { EMAIL_PREFIX, blockers, isOurFile, isOurs } from '../k6/live-guard.mjs'

const subs = new Set(['mine'])
describe('live load test', () => {
  it('refuses_to_run_while_real_teams_exist', () => {
    expect(blockers([{ PK: 'USER#x', type: 'user' }, { PK: 'SETTINGS', type: 'settings' }])).toHaveLength(0)
    expect(blockers([{ PK: 'TEAM#x', type: 'team' }])).toHaveLength(1)
  })
  it('cleanup_never_touches_what_it_did_not_make', () => {
    const real = [['TEAM#real', 'META', 'team'], ['TEAM#real', 'REVIEW#judge', 'review'], ['PS#AI-01', 'META', 'ps'], ['USER#real', 'META', 'user'], ['ASSIGN#judge', 'TEAM#real', 'assign'], ['SETTINGS', 'META', 'settings'], ['PAYMENT#pay_1', 'META', 'payment']]
    for (const [PK, SK, type] of real) expect(isOurs({ PK, SK, type, teamId: 'real' }, subs)).toBe(false)
    expect(isOurFile('ppt/real/a.pdf', subs)).toBe(false)
    expect(isOurFile('ppt/mine/a.pdf', subs)).toBe(true)
  })
  it('cleanup_removes_everything_it_made', () => {
    for (const [PK, SK, type] of [['TEAM#mine', 'HOLD', 'hold'], ['ASSIGN#mine', 'TEAM#mine', 'assign'], ['USER#mine', 'META', 'user'], ['PS#ZZLOAD-AI-01', 'META', 'ps'], ['PAYMENT#p', 'META', 'payment']])
      expect(isOurs({ PK, SK, type, teamId: 'mine' }, subs)).toBe(true)
  })
  it('its_emails_go_only_to_the_amazon_test_mailbox', () => { expect(EMAIL_PREFIX).toMatch(/^success\+/) })
})
