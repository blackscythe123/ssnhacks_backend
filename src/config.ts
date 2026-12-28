// All runtime settings come from environment variables so the same code runs
// locally (DynamoDB Local, files on disk, emails logged) and on Lambda.
const stage = process.env.STAGE ?? 'local'

export const config = {
  stage,
  region: process.env.AWS_REGION ?? 'ap-south-1',
  tableName: process.env.TABLE_NAME ?? 'ssnhacks-local',
  bucketName: process.env.BUCKET_NAME ?? '',
  dynamoEndpoint: process.env.DYNAMODB_ENDPOINT, // http://localhost:8000 for DynamoDB Local
  // Local-only login bypass. Never honoured outside STAGE=local (see test/auth.test.ts).
  devAuth: process.env.DEV_AUTH === '1' && stage === 'local',
  // Signs QR tickets and local file links. Must be set (long and random) outside local.
  signingSecret: process.env.SIGNING_SECRET ?? (stage === 'local' ? 'local-only-not-secret' : ''),
  emailFrom: process.env.EMAIL_FROM ?? '',
  /** Links and the logo in emails point here. */
  dashboardUrl: process.env.DASHBOARD_URL ?? 'http://localhost:5173',
  publicApiUrl: process.env.PUBLIC_API_URL ?? 'http://localhost:3000',
  localFilesDir: process.env.LOCAL_FILES_DIR ?? '.local-files',
} as const

export function assertConfig() {
  if (config.stage !== 'local') {
    if (config.signingSecret.length < 32) throw new Error('SIGNING_SECRET must be at least 32 characters')
    if (!config.bucketName) throw new Error('BUCKET_NAME is required')
  }
}
