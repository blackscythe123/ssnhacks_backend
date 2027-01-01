// Runs the k6 phases against a fresh local API (own port + empty DynamoDB Local table).
// Usage: node k6/run.mjs   (needs DynamoDB Local: pnpm db:up, and k6 on PATH or K6_BIN)
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createInterface } from 'node:readline'

const run = Date.now()
const port = 3002
const k6 = process.env.K6_BIN || 'k6'
const env = {
  ...process.env, STAGE: 'local', DEV_AUTH: '1', PORT: String(port), DYNAMODB_ENDPOINT: process.env.DYNAMODB_ENDPOINT || 'http://localhost:8000',
  TABLE_NAME: `ssnhacks-k6-${run}`, LOCAL_FILES_DIR: `.local-files-test/k6-${run}`, PUBLIC_API_URL: `http://localhost:${port}`,
}
const api = spawn(process.execPath, ['--import', 'tsx', 'src/local.ts'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
let emails = 0
createInterface({ input: api.stdout }).on('line', (l) => { if (l.startsWith('[email]')) emails++ })
const up = async () => { for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${port}/health`)).ok) return } catch {} await new Promise((r) => setTimeout(r, 200)) } throw new Error('API did not start') }

let failed = false
try {
  await up()
  for (const phase of ['round1', 'spike', 'judging', 'round2']) {
    console.log(`\n=== k6 phase: ${phase} ===`)
    // Async on purpose: a blocking spawn would stop us draining the API's output.
    const code = await new Promise((done) => spawn(k6, ['run', '--quiet', '-e', `API_URL=http://localhost:${port}`, `k6/${phase}.js`], { stdio: 'inherit', env }).on('close', done).on('error', (e) => { console.error(e.message); done(1) }))
    if (code !== 0) { failed = true; console.error(`phase ${phase} failed (exit ${code})`); break }
  }
  // One email per round 1 result, and one per approved payment.
  const want = Number(process.env.TEAMS || 300) + Number(process.env.SELECT || 30)
  if (!failed && emails !== want) { failed = true; console.error(`expected ${want} emails, saw ${emails}`) }
  console.log(`\nemails the API would have sent: ${emails}`)
} finally {
  api.kill()
  rmSync(env.LOCAL_FILES_DIR, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
