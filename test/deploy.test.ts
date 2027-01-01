import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deliverEmails } from '../src/lib/email.js'

const t = readFileSync('infra/template.yaml', 'utf8')
describe('aws template', () => {
  it('every_named_resource_starts_with_ssnhacks_so_the_shared_account_stays_safe', () => {
    const names = [...t.matchAll(/^\s+(?:TableName|BucketName|FunctionName|RoleName|UserPoolName|ClientName|Name|LogGroupName): (.+)$/gm)].map((m) => m[1]!)
    expect(names.length).toBeGreaterThan(8)
    for (const n of names) expect(n).toMatch(/ssnhacks|^!Ref ApiFunction$/)
  })
  it('the_deployed_api_never_enables_the_local_login_bypass', () => {
    expect(t).toMatch(/STAGE: prod/)
    expect(t).not.toMatch(/DEV_AUTH/)
  })
  it('the_api_may_do_every_kind_of_database_call_the_code_makes', () => {
    const code = ['db', 'model', 'round2'].map((f) => readFileSync(`src/lib/${f}.ts`, 'utf8')).join()
    for (const c of ['Get', 'Put', 'Query', 'Scan']) if (code.includes(`new ${c}Command`)) expect(t).toMatch(new RegExp(`"dynamodb:${c}(Item)?"`))
  })
  it('every_route_except_health_needs_a_login', () => {
    const open = t.split('\n').filter((l) => l.includes('RouteKey:') && !l.includes('AuthorizationType: JWT'))
    expect(open).toHaveLength(1)
    expect(open[0]).toContain('GET /health')
  })
  it('signing_in_again_never_sends_an_email', () => {
    expect(t).toMatch(/AllowedFirstAuthFactors: \[PASSWORD\]/)
    expect(t + readFileSync('web/src/cognito.ts', 'utf8')).not.toMatch(/EMAIL_OTP|ALLOW_USER_AUTH\b/)
  })
  it('the_own_domain_is_allowed_everywhere_the_cloudfront_address_is', () => {
    const origins = t.split('\n').filter((l) => /AllowedOrigins:|AllowOrigins:|ALLOWED_ORIGINS:/.test(l))
    expect(origins).toHaveLength(3)
    for (const l of origins) expect(l).toContain('https://${DashboardDomain}')
  })
  it('the_live_test_refuses_to_run_once_real_accounts_exist', () => {
    expect(readFileSync('web/e2e/live-smoke.mjs', 'utf8')).toContain('Real accounts exist')
  })
  it('no_bucket_is_public', () => {
    expect(t.match(/Type: AWS::S3::Bucket$/gm)).toHaveLength(2)
    expect(t.match(/RestrictPublicBuckets: true/g)).toHaveLength(2)
  })
})

describe('bulk email', () => {
  it('one_bad_address_does_not_stop_the_rest', async () => {
    const got: string[] = []
    const list = Array.from({ length: 25 }, (_, i) => ({ to: `t${i}`, subject: 's', heading: 'h', body: ['x'] }))
    const r = await deliverEmails(list, async (e) => { if (e.to === 't3') throw new Error('bounced'); got.push(e.to) }, 0)
    expect(r).toEqual({ sent: 24, failed: 1 })
    expect(got).toHaveLength(24)
  })
})

describe('public repo', () => {
  it('the_handover_doc_never_contains_logins', () => {
    const doc = readFileSync('docs/handover.md', 'utf8')
    expect(doc).not.toMatch(/simulator\.amazonses|\| Password \||\b[a-z2-9]{4}(-[a-z2-9]{4}){3}\b/)
  })
})
