import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2'
import { config } from '../config.js'

export interface Email { to: string; subject: string; text: string }

/** Local runs keep emails here (and log them) instead of sending. */
export const localOutbox: Email[] = []
let ses: SESv2Client | undefined

export async function sendEmail(e: Email) {
  if (config.stage === 'local') {
    localOutbox.push(e)
    console.log(`[email] to=${e.to} subject="${e.subject}"`)
    return
  }
  ses ??= new SESv2Client({ region: config.region })
  await ses.send(
    new SendEmailCommand({
      FromEmailAddress: config.emailFrom,
      Destination: { ToAddresses: [e.to] },
      Content: { Simple: { Subject: { Data: e.subject }, Body: { Text: { Data: e.text } } } },
    }),
  )
}
