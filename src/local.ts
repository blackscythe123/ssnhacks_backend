import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { config } from './config.js'

const port = Number(process.env.PORT ?? 3000)
serve({ fetch: createApp({ devAuth: config.devAuth }).fetch, port }, () =>
  console.log(`ssnhacks api on http://localhost:${port} (stage=${config.stage}, devAuth=${config.devAuth})`),
)
