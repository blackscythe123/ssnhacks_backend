import { handle } from '@hono/aws-lambda'
import { createApp } from './app.js'
import { assertConfig, config } from './config.js'
import { releaseExpiredHolds } from './lib/round2.js'

assertConfig()
const http = handle(createApp({ devAuth: config.devAuth }))

/** HTTP requests come from API Gateway; the every-minute EventBridge schedule releases expired holds. */
export const handler = async (event: unknown, context: unknown) => {
  if ((event as { source?: string })?.source === 'aws.events' || (event as { task?: string })?.task === 'release-holds') {
    return { released: await releaseExpiredHolds() }
  }
  return http(event as Parameters<typeof http>[0], context as Parameters<typeof http>[1])
}
