// Deploys the API and dashboard. Usage: AWS_PROFILE=... pnpm run deploy
// Turn email on (after verifying the sender in SES): EMAIL_FROM=a@b.c [EMAIL_IDENTITY=b.c] pnpm run deploy
import { execFileSync, execSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'

const region = 'ap-south-1', stack = 'ssnhacks', secretName = '/ssnhacks/signing-secret'
const env = { ...process.env, AWS_REGION: region, AWS_PAGER: '', MSYS_NO_PATHCONV: '1' }
const aws = (...a) => execFileSync('aws', [...a, '--region', region], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const tryAws = (...a) => { try { return aws(...a) } catch { return null } }
const sh = (cmd, extra = {}) => execSync(cmd, { stdio: 'inherit', env: { ...env, ...extra } })

const account = aws('sts', 'get-caller-identity', '--query', 'Account', '--output', 'text')
const bucket = `ssnhacks-deploy-${account}`

sh('pnpm build')
mkdirSync('.deploy', { recursive: true })
rmSync('.deploy/api.zip', { force: true })
if (process.platform === 'win32') execFileSync('C:\\Windows\\System32\\tar.exe', ['-a', '-cf', '.deploy/api.zip', '-C', 'dist', 'lambda.mjs'])
else execSync('zip -jq .deploy/api.zip dist/lambda.mjs')
const codeKey = `api/${createHash('sha256').update(readFileSync('dist/lambda.mjs')).digest('hex').slice(0, 16)}.zip`

if (tryAws('s3api', 'head-bucket', '--bucket', bucket) === null) {
  aws('s3api', 'create-bucket', '--bucket', bucket, '--create-bucket-configuration', `LocationConstraint=${region}`)
}
aws('s3', 'cp', '.deploy/api.zip', `s3://${bucket}/${codeKey}`)

// Tickets are signed with this, so it must stay the same across deploys and machines.
let secret = tryAws('ssm', 'get-parameter', '--name', secretName, '--with-decryption', '--query', 'Parameter.Value', '--output', 'text')
if (!secret) {
  secret = randomBytes(32).toString('hex')
  aws('ssm', 'put-parameter', '--name', secretName, '--type', 'SecureString', '--value', secret)
}

const params = [`CodeBucket=${bucket}`, `CodeKey=${codeKey}`, `SigningSecret=${secret}`]
if (process.env.EMAIL_FROM) params.push(`EmailFrom=${process.env.EMAIL_FROM}`, `EmailIdentity=${process.env.EMAIL_IDENTITY || process.env.EMAIL_FROM}`)
if (process.env.DASHBOARD_DOMAIN) {
  if (!process.env.DASHBOARD_CERT_ARN) throw new Error('DASHBOARD_DOMAIN needs DASHBOARD_CERT_ARN (an issued certificate in us-east-1)')
  params.push(`DashboardDomain=${process.env.DASHBOARD_DOMAIN}`, `DashboardCertArn=${process.env.DASHBOARD_CERT_ARN}`)
}
console.log('deploying the stack (the first time takes a few minutes)')
try {
  aws('cloudformation', 'deploy', '--stack-name', stack, '--template-file', 'infra/template.yaml', '--capabilities', 'CAPABILITY_NAMED_IAM',
    '--no-fail-on-empty-changeset', '--tags', 'project=ssnhacks', '--parameter-overrides', ...params)
} catch (e) {
  console.error(String(e.stderr || 'deploy failed')) // not e.message: it would print the signing secret
  console.error(tryAws('cloudformation', 'describe-stack-events', '--stack-name', stack, '--query', "StackEvents[?contains(ResourceStatus,'FAILED')].[LogicalResourceId,ResourceStatusReason]", '--output', 'text'))
  process.exit(1)
}
const out = Object.fromEntries(JSON.parse(aws('cloudformation', 'describe-stacks', '--stack-name', stack, '--query', 'Stacks[0].Outputs', '--output', 'json')).map((o) => [o.OutputKey, o.OutputValue]))

sh('pnpm --filter ssnhacks-dashboard build', { VITE_API_URL: out.ApiUrl, VITE_COGNITO_CLIENT_ID: out.UserPoolClientId, VITE_COGNITO_REGION: region, VITE_DEV_LOGIN: '0' })
aws('s3', 'sync', 'web/dist', `s3://${out.WebBucketName}`, '--exclude', 'index.html', '--cache-control', 'public,max-age=31536000,immutable')
aws('s3', 'cp', 'web/dist/index.html', `s3://${out.WebBucketName}/index.html`, '--cache-control', 'no-cache')
aws('cloudfront', 'create-invalidation', '--distribution-id', out.DistributionId, '--paths', '/index.html', '/')
console.log(JSON.stringify(out, null, 2))
