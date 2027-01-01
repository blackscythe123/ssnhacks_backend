// Runs the k6 event on the DEPLOYED system with throwaway accounts, then removes everything it made.
// Usage: AWS_PROFILE=... node k6/live.mjs            (refuses if real teams exist)
//        AWS_PROFILE=... node k6/live.mjs --cleanup  (after a crash)
//        AWS_PROFILE=... PHASES=browser node k6/live.mjs  (one team, real pages in real Chrome)
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { CloudFormationClient, DescribeStacksCommand } from '@aws-sdk/client-cloudformation'
import * as C from '@aws-sdk/client-cognito-identity-provider'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { BatchWriteCommand, DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb'
import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { EMAIL_PREFIX, PS_PREFIX, blockers, isOurFile, isOurs } from './live-guard.mjs'

const region = 'ap-south-1', Table = 'ssnhacks-main', USERS = '.deploy/live-users.json', SAVED = '.deploy/live-settings.json'
const opts = { region, maxAttempts: 8 }
const db = DynamoDBDocumentClient.from(new DynamoDBClient(opts)), cognito = new C.CognitoIdentityProviderClient(opts), s3 = new S3Client(opts)
const out = Object.fromEntries((await new CloudFormationClient(opts).send(new DescribeStacksCommand({ StackName: 'ssnhacks' }))).Stacks[0].Outputs.map((o) => [o.OutputKey, o.OutputValue]))
const Pool = out.UserPoolId, Bucket = out.WebBucketName.replace('-web-', '-files-'), settingsKey = { PK: 'SETTINGS', SK: 'META' }

const scan = async () => { const all = []; let k; do { const r = await db.send(new ScanCommand({ TableName: Table, ConsistentRead: true, ExclusiveStartKey: k })); all.push(...r.Items); k = r.LastEvaluatedKey } while (k); return all }
/** Starts at most `perSecond` a second: the login service limits are shared with the rest of the AWS account. */
const paced = (list, perSecond, fn) => Promise.all(list.map(async (x, i) => { await new Promise((r) => setTimeout(r, (i * 1000) / perSecond)); return fn(x) }))
const ourUsers = async () => {
  const all = []; let t
  do { const r = await cognito.send(new C.ListUsersCommand({ UserPoolId: Pool, Filter: `email ^= "${EMAIL_PREFIX}"`, PaginationToken: t })); all.push(...r.Users); t = r.PaginationToken } while (t)
  return all
}

async function cleanup() {
  const users = await ourUsers(), subs = new Set(users.map((u) => u.Attributes.find((a) => a.Name === 'sub').Value))
  const rows = (await scan()).filter((i) => isOurs(i, subs))
  for (let i = 0; i < rows.length; i += 25) {
    let todo = { [Table]: rows.slice(i, i + 25).map(({ PK, SK }) => ({ DeleteRequest: { Key: { PK, SK } } })) }
    while (Object.keys(todo).length) todo = (await db.send(new BatchWriteCommand({ RequestItems: todo }))).UnprocessedItems ?? {}
  }
  const files = []; let t
  do { const r = await s3.send(new ListObjectsV2Command({ Bucket, ContinuationToken: t })); files.push(...(r.Contents ?? []).filter((f) => isOurFile(f.Key, subs))); t = r.NextContinuationToken } while (t)
  for (let i = 0; i < files.length; i += 1000) await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: files.slice(i, i + 1000).map((f) => ({ Key: f.Key })) } }))
  if (existsSync(SAVED)) {
    const { item } = JSON.parse(readFileSync(SAVED, 'utf8'))
    await db.send(item ? new PutCommand({ TableName: Table, Item: item }) : new DeleteCommand({ TableName: Table, Key: settingsKey }))
    rmSync(SAVED)
  }
  await paced(users, 15, (u) => cognito.send(new C.AdminDeleteUserCommand({ UserPoolId: Pool, Username: u.Username })))
  rmSync(USERS, { force: true })
  console.log(`cleanup: ${rows.length} rows, ${files.length} files, ${users.length} accounts removed`)
  const left = (await scan()).filter((i) => isOurs(i, subs)).length + (await ourUsers()).length
  if (left) throw new Error(`cleanup left ${left} things behind`)
}

if (process.argv.includes('--cleanup')) { await cleanup(); process.exit(0) }

const before = await scan()
if (blockers(before).length) throw new Error('Real event data exists. This test only runs before teams register.')
if ((await ourUsers()).length || existsSync(SAVED)) throw new Error('A past run was not cleaned up. Run with --cleanup first.')
mkdirSync('.deploy', { recursive: true })
writeFileSync(SAVED, JSON.stringify({ item: (await db.send(new GetCommand({ TableName: Table, Key: settingsKey }))).Item ?? null }))

const phases = (process.env.PHASES || 'round1,spike,judging,round2').split(','), BROWSER = phases.includes('browser')
if (BROWSER && phases.length > 1) throw new Error('Run the browser phase on its own.')
const TEAMS = BROWSER ? 1 : Number(process.env.TEAMS || 300), pad = (i) => String(i).padStart(3, '0')
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i))
const people = [
  { label: 'load-admin', group: 'admin' }, ...range(BROWSER ? 1 : 12, (i) => ({ label: `load-rev-${i}`, group: 'reviewer' })),
  ...range(BROWSER ? 1 : 16, (i) => ({ label: `load-vol-${i}`, group: 'volunteer' })), ...range(TEAMS, (i) => ({ label: `load-team-${pad(i)}` })),
]
let failed = false
try {
  console.log(`creating ${people.length} accounts`)
  await paced(people, 12, async (p) => {
    p.email = `${EMAIL_PREFIX}${p.label}@simulator.amazonses.com`; p.password = `Aa1!${randomBytes(12).toString('hex')}`
    const r = await cognito.send(new C.AdminCreateUserCommand({ UserPoolId: Pool, Username: p.email, MessageAction: 'SUPPRESS', UserAttributes: [{ Name: 'email', Value: p.email }, { Name: 'email_verified', Value: 'true' }] }))
    p.sub = r.User.Attributes.find((a) => a.Name === 'sub').Value
    await cognito.send(new C.AdminSetUserPasswordCommand({ UserPoolId: Pool, Username: p.email, Password: p.password, Permanent: true }))
    if (p.group) await cognito.send(new C.AdminAddUserToGroupCommand({ UserPoolId: Pool, Username: p.email, GroupName: p.group }))
  })
  // The same sign-in call the dashboard makes.
  const took = []
  await paced(people, 60, async (p) => {
    const t = Date.now()
    const r = await cognito.send(new C.InitiateAuthCommand({ AuthFlow: 'USER_PASSWORD_AUTH', ClientId: out.UserPoolClientId, AuthParameters: { USERNAME: p.email, PASSWORD: p.password } }))
    took.push(Date.now() - t); p.token = r.AuthenticationResult.IdToken
  })
  took.sort((a, b) => a - b)
  console.log(`sign-ins: ${took.length} at 60 a second, p95 ${took[Math.floor(took.length * 0.95)]} ms, slowest ${took.at(-1)} ms`)
  writeFileSync(USERS, JSON.stringify(people.map(({ label, sub, token, email, password }) => ({ label, sub, token, ...(BROWSER ? { email, password } : {}) }))))
  for (const phase of phases) {
    console.log(`\n=== live k6 phase: ${phase} ===`)
    const r = BROWSER ? spawnSync(process.execPath, ['web/e2e/live-walk.mjs', USERS, out.DashboardUrl, out.ApiUrl], { stdio: 'inherit' }) : spawnSync(process.env.K6_BIN || 'k6', ['run', '--quiet', '-e', `API_URL=${out.ApiUrl}`, '-e', `USERS_FILE=../${USERS}`, '-e', `PS_PREFIX=${PS_PREFIX}`, '-e', `TEAMS=${TEAMS}`, '-e', `SELECT=${process.env.SELECT || 150}`, '-e', 'BIG_DECKS=5', `k6/${phase}.js`], { stdio: 'inherit' })
    if (r.status !== 0) { failed = true; console.error(`phase ${phase} failed (exit ${r.status})`); if (phase !== 'spike') break }
  }
  await new Promise((r) => setTimeout(r, BROWSER ? 3000 : 35_000)) // the queued emails read nothing from the table, but let them finish
} catch (e) { failed = true; console.error(e) } finally { await cleanup() }
process.exit(failed ? 1 : 0)
