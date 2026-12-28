import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2'
import { config } from '../config.js'
import { renderEmail, type Message } from './email-template.js'

export interface Email extends Message { to: string; subject: string }

/** Local runs keep emails here (and log them) instead of sending. */
export const localOutbox: Email[] = []
const PER_SECOND = 10
let ses: SESv2Client | undefined
let lambda: LambdaClient | undefined

/**
 * Hands emails to a background run of this Lambda, so a request never waits for
 * hundreds of sends. Never throws: the saved decision matters more than the email.
 */
export async function queueEmails(emails: Email[]) {
  if (!emails.length) return
  if (config.stage === 'local') {
    for (const e of emails) { localOutbox.push(e); console.log(`[email] to=${e.to} subject="${e.subject}"`) }
    return
  }
  if (!config.emailFrom) return console.warn(`email is off (EMAIL_FROM not set); skipped ${emails.length}`)
  try {
    lambda ??= new LambdaClient({ region: config.region })
    for (let i = 0; i < emails.length; i += 300) {
      await lambda.send(new InvokeCommand({
        FunctionName: process.env.AWS_LAMBDA_FUNCTION_NAME, InvocationType: 'Event',
        Payload: Buffer.from(JSON.stringify({ task: 'send-emails', emails: emails.slice(i, i + 300) })),
      }))
    }
  } catch (e) { console.error('could not queue emails', e) }
}

const sendOne = async (e: Email) => {
  ses ??= new SESv2Client({ region: config.region })
  const { html, text } = renderEmail(e, config.dashboardUrl)
  await ses.send(new SendEmailCommand({
    FromEmailAddress: `SSN Hacks <${config.emailFrom}>`, Destination: { ToAddresses: [e.to] },
    Content: { Simple: { Subject: { Data: e.subject, Charset: 'UTF-8' }, Body: { Html: { Data: html, Charset: 'UTF-8' }, Text: { Data: text, Charset: 'UTF-8' } } } },
  }))
}

/** Background run. One bad address must not stop the rest, or make Lambda retry and send duplicates. */
export async function deliverEmails(emails: Email[], send: (e: Email) => Promise<void> = sendOne, pauseMs = 1000) {
  let sent = 0, failed = 0
  for (let i = 0; i < emails.length; i += PER_SECOND) {
    const results = await Promise.allSettled(emails.slice(i, i + PER_SECOND).map(send))
    for (const r of results) {
      if (r.status === 'fulfilled') sent++
      else { failed++; console.error('email failed', r.reason instanceof Error ? r.reason.name : r.reason) }
    }
    if (i + PER_SECOND < emails.length) await new Promise((r) => setTimeout(r, pauseMs))
  }
  return { sent, failed }
}
