import { CreateTableCommand, DynamoDBClient, ResourceInUseException } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { config } from '../config.js'

export const ddb = DynamoDBDocumentClient.from(
  new DynamoDBClient({
    region: config.region,
    maxAttempts: 6,
    ...(config.dynamoEndpoint
      ? { endpoint: config.dynamoEndpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } }
      : {}),
  }),
  { marshallOptions: { removeUndefinedValues: true } },
)

/**
 * Single table. Keys:
 *   TEAM#<teamId>        META | SUBMISSION | HOLD | REVIEW#<reviewerSub>
 *   PS                   PS#<psId>         (together, so listing them is one small read)
 *   PAYMENT#<paymentId>  META          (one payment ID can back one team only)
 *   ASSIGN#<reviewerSub> TEAM#<teamId>  (review assignments)
 *   SETTINGS             META
 * Every item has `type` so staff pages can read the lists with one scan. Nothing a team does may scan:
 * 150 teams doing so at once is more than DynamoDB allows (test/reads.test.ts).
 */
export const key = {
  team: (id: string) => ({ PK: `TEAM#${id}`, SK: 'META' }),
  submission: (id: string) => ({ PK: `TEAM#${id}`, SK: 'SUBMISSION' }),
  hold: (id: string) => ({ PK: `TEAM#${id}`, SK: 'HOLD' }),
  review: (teamId: string, reviewer: string) => ({ PK: `TEAM#${teamId}`, SK: `REVIEW#${reviewer}` }),
  ps: (id: string) => ({ PK: 'PS', SK: `PS#${id}` }),
  payment: (id: string) => ({ PK: `PAYMENT#${id}`, SK: 'META' }),
  assign: (reviewer: string, teamId: string) => ({ PK: `ASSIGN#${reviewer}`, SK: `TEAM#${teamId}` }),
  settings: () => ({ PK: 'SETTINGS', SK: 'META' }),
}

export async function createTableIfMissing(tableName = config.tableName) {
  try {
    await ddb.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'PK', AttributeType: 'S' },
          { AttributeName: 'SK', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'PK', KeyType: 'HASH' },
          { AttributeName: 'SK', KeyType: 'RANGE' },
        ],
      }),
    )
  } catch (e) {
    if (!(e instanceof ResourceInUseException)) throw e
  }
}
