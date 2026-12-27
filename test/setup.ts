import { randomUUID } from 'node:crypto'
import { beforeAll } from 'vitest'

// Each test file gets its own fresh table in DynamoDB Local (in-memory, gone on restart).
process.env.TABLE_NAME = `ssnhacks-test-${randomUUID()}`
process.env.LOCAL_FILES_DIR = `.local-files-test/${randomUUID()}`
beforeAll(async () => {
  const { createTableIfMissing } = await import('../src/lib/db.js')
  await createTableIfMissing()
})
