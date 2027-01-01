// Compares this Terraform with the LIVE system. Read only: it plans an import in a scratch folder and never applies it.
// Usage (after pnpm build): AWS_PROFILE=... node infra/terraform/compare.mjs
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url)), work = join(here, '../../.deploy/tf'), cache = join(here, '../../.deploy/tfcache') // same depth, so ../../dist still works
const env = { ...process.env, AWS_REGION: 'ap-south-1', AWS_PAGER: '', TF_IN_AUTOMATION: '1', TF_REGISTRY_CLIENT_RETRY: '10', TF_PLUGIN_CACHE_DIR: cache }
const run = (cmd, a, o = {}) => execFileSync(cmd, a, { env, encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'inherit'], ...o })
const aws = (...a) => JSON.parse(run('aws', [...a, '--output', 'json']))

const id = Object.fromEntries(aws('cloudformation', 'list-stack-resources', '--stack-name', 'ssnhacks').StackResourceSummaries.map((r) => [r.LogicalResourceId, r.PhysicalResourceId]))
const fn = aws('lambda', 'get-function-configuration', '--function-name', id.ApiFunction).Environment.Variables
const cdn = aws('cloudfront', 'get-distribution', '--id', id.Cdn).Distribution.DistributionConfig
env.TF_VAR_signing_secret = fn.SIGNING_SECRET // in memory only, never printed
env.TF_VAR_email_from = fn.EMAIL_FROM
env.TF_VAR_email_identity = fn.EMAIL_FROM.split('@')[1] ?? ''
env.TF_VAR_dashboard_domain = cdn.Aliases.Items?.[0] ?? ''
env.TF_VAR_dashboard_cert_arn = cdn.ViewerCertificate.ACMCertificateArn ?? ''

const imports = {
  'aws_dynamodb_table.main': id.Table,
  'aws_s3_bucket.files': id.FilesBucket, 'aws_s3_bucket_public_access_block.files': id.FilesBucket, 'aws_s3_bucket_cors_configuration.files': id.FilesBucket,
  'aws_s3_bucket.web': id.WebBucket, 'aws_s3_bucket_public_access_block.web': id.WebBucket, 'aws_s3_bucket_policy.web': id.WebBucket,
  'aws_cloudfront_origin_access_control.web': id.Oac, 'aws_cloudfront_distribution.web': id.Cdn,
  'aws_cognito_user_pool.users': id.UserPool, 'aws_cognito_user_pool_client.dashboard': `${id.UserPool}/${id.UserPoolClient}`,
  ...Object.fromEntries(['reviewer', 'volunteer', 'admin'].map((g) => [`aws_cognito_user_group.staff["${g}"]`, `${id.UserPool}/${g}`])),
  'aws_iam_role.api': id.ApiRole, 'aws_iam_role_policy.api': `${id.ApiRole}:ssnhacks-api`, 'aws_cloudwatch_log_group.api': id.ApiLogs, 'aws_lambda_function.api': id.ApiFunction,
  'aws_apigatewayv2_api.api': id.HttpApi, 'aws_apigatewayv2_authorizer.cognito': `${id.HttpApi}/${id.Authorizer}`, 'aws_apigatewayv2_integration.api': `${id.HttpApi}/${id.Integration}`,
  'aws_apigatewayv2_route.health': `${id.HttpApi}/${id.HealthRoute}`, 'aws_apigatewayv2_stage.live': `${id.HttpApi}/$default`,
  ...Object.fromEntries(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => [`aws_apigatewayv2_route.signed_in["${m}"]`, `${id.HttpApi}/${id[`${m[0]}${m.slice(1).toLowerCase()}Route`]}`])),
  'aws_cloudwatch_event_rule.release_holds': id.ReleaseHolds, 'aws_cloudwatch_event_target.release_holds': `${id.ReleaseHolds}/api`,
}
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true }); mkdirSync(cache, { recursive: true })
try {
  for (const f of readdirSync(here).filter((f) => /\.(tf|html|hcl)$/.test(f))) cpSync(join(here, f), join(work, f))
  writeFileSync(join(work, 'imports.tf'), Object.entries(imports).map(([to, i]) => `import {\n  to = ${to}\n  id = "${i}"\n}\n`).join(''))
  run('terraform', ['init', '-input=false', '-no-color'], { cwd: work })
  run('terraform', ['plan', '-input=false', '-no-color', '-lock=false', '-out=plan.bin'], { cwd: work })
  const changes = JSON.parse(run('terraform', ['show', '-json', 'plan.bin'], { cwd: work })).resource_changes.filter((c) => c.mode === 'managed')
  let same = 0
  const list = []
  for (const c of changes) {
    const { actions, before, after, after_unknown: unknown } = c.change
    if (actions.join() === 'no-op') { same++; continue }
    const keys = actions.join() === 'create' ? [] : Object.keys({ ...before, ...after }).filter((k) => !unknown?.[k] && JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]))
    list.push(`${actions.join('+').padEnd(14)} ${c.address}  ${keys.join(', ')}`)
    if (process.argv.includes('--values')) for (const k of keys) if (k !== 'environment') list.push(`    ${k}: ${JSON.stringify(before?.[k])?.slice(0, 250)} -> ${JSON.stringify(after?.[k])?.slice(0, 250)}`)
  }
  console.log(`${same} of ${changes.length} resources are identical to the live system\n${list.join('\n')}`)
  const danger = changes.filter((c) => c.change.actions.includes('delete'))
  if (danger.length) { console.error(`WOULD DELETE OR REPLACE: ${danger.map((c) => c.address).join(', ')}`); process.exitCode = 1 }
} finally { rmSync(work, { recursive: true, force: true }) } // the plan holds the signing secret
