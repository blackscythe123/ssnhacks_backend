import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { codeEmailHtml } from '../src/lib/email-template.js'

const cfn = readFileSync('infra/template.yaml', 'utf8'), tf = readFileSync('infra/terraform/main.tf', 'utf8')
const one = (s: string, re: RegExp) => { const m = s.match(re); if (!m) throw new Error(`not found: ${re}`); return m[1]!.replace(/["\s]/g, '') }
const quoted = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => m[1]!).sort()

describe('the terraform copy', () => {
  it('has_the_same_sizes_and_limits_as_the_live_template', () => {
    for (const [a, b] of [
      [/Runtime: (.+)/, /runtime\s+= (.+)/], [/MemorySize: (\d+)/, /memory_size\s+= (\d+)/], [/Timeout: (\d+)/, /\btimeout\s+= (\d+)/],
      [/ThrottlingRateLimit: (\d+)/, /throttling_rate_limit\s+= (\d+)/], [/ThrottlingBurstLimit: (\d+)/, /throttling_burst_limit\s+= (\d+)/],
      [/MinimumLength: (\d+)/, /minimum_length\s+= (\d+)/], [/IdTokenValidity: (\d+)/, /id_token_validity\s+= (\d+)/],
      [/RetentionInDays: (\d+)/, /retention_in_days\s+= (\d+)/], [/ScheduleExpression: (.+)/, /schedule_expression\s+= (.+)/],
      [/AllowedFirstAuthFactors: \[(.+?)\]/, /allowed_first_auth_factors = \[(.+?)\]/], [/ExplicitAuthFlows: \[(.+?)\]/, /explicit_auth_flows\s+= \[(.+?)\]/],
      [/UserPoolTier: (.+)/, /user_pool_tier\s+= (.+)/], [/PriceClass: (.+)/, /price_class\s+= (.+)/],
    ] as const) expect(one(tf, b), String(a)).toBe(one(cfn, a))
  })
  it('gives_the_api_the_same_permissions_and_settings', () => {
    const actions = /"((?:dynamodb|s3|lambda|logs|ses):\w+)"/g
    const all = (s: string) => [...new Set(quoted(s, actions))]
    expect(all(tf)).toEqual(all(cfn.replace(/Action: ((?:s3|lambda|ses|dynamodb):\w+)/g, 'Action: "$1"')))
    const vars = cfn.slice(cfn.indexOf('        Variables:'), cfn.indexOf('  HttpApi:'))
    const tfVars = tf.slice(tf.indexOf('variables = {'), tf.indexOf('depends_on = [aws_cloudwatch'))
    expect(quoted(tfVars, /^\s+([A-Z_]+)\s+=/gm)).toEqual(quoted(vars, /^\s+([A-Z_]+): /gm))
  })
  it('sends_the_same_code_email', () => { expect(readFileSync('infra/terraform/code-email.html', 'utf8')).toBe(codeEmailHtml('${Site}')) })
  it('can_never_delete_the_teams_data_or_accounts', () => { expect(tf.match(/prevent_destroy = true/g)).toHaveLength(3) })
  it('never_replaces_the_login_client', () => { expect(tf).not.toMatch(/^\s*generate_secret/m) })
})
