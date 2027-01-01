import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { config } from './config.js'
import { createTableIfMissing } from './lib/db.js'
import { releaseExpiredHolds } from './lib/round2.js'

await createTableIfMissing()
setInterval(() => void releaseExpiredHolds().catch(console.error), 60_000) // on AWS a schedule does this
const port = Number(process.env.PORT ?? 3000)
serve({ fetch: createApp({ devAuth: config.devAuth }).fetch, port }, () =>
  console.log(`ssnhacks api on http://localhost:${port} (stage=${config.stage}, devAuth=${config.devAuth}, table=${config.tableName})`),
)
