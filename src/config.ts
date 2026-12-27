// All runtime settings come from environment variables so the same code runs
// locally (DynamoDB Local) and on Lambda.
export const config = {
  stage: process.env.STAGE ?? 'local',
  region: process.env.AWS_REGION ?? 'ap-south-1',
  tableName: process.env.TABLE_NAME ?? 'ssnhacks-local',
  bucketName: process.env.BUCKET_NAME ?? 'ssnhacks-local-files',
  dynamoEndpoint: process.env.DYNAMODB_ENDPOINT, // set to http://localhost:8000 for DynamoDB Local
  // Local-only login bypass. Never honoured outside STAGE=local (see test/auth.test.ts).
  devAuth: process.env.DEV_AUTH === '1' && (process.env.STAGE ?? 'local') === 'local',
} as const
