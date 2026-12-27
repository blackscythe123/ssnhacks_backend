import { handle } from '@hono/aws-lambda'
import { createApp } from './app.js'
import { assertConfig, config } from './config.js'
import { deliverEmails, type Email } from './lib/email.js'
import { releaseExpiredHolds } from './lib/round2.js'

assertConfig()
const http = handle(createApp({ devAuth: config.devAuth }))

/** HTTP requests come from API Gateway; the every-minute EventBridge schedule releases expired holds. */
export const handler = async (event: unknown, context: unknown) => {
  // Only AWS can send these: a web request always arrives wrapped in API Gateway's own event shape.
  const { task, emails } = (event ?? {}) as { task?: string; emails?: Email[] }
  if (task === 'release-holds') return { released: await releaseExpiredHolds() }
  if (task === 'send-emails') return deliverEmails(emails ?? [])
  return http(event as Parameters<typeof http>[0], context as Parameters<typeof http>[1])
}
