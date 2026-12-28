/** What an email says. The look is added only when it is sent, so a queue of 300 stays small. */
export interface Message { heading: string; body: string[]; quote?: string; button?: { label: string; path: string } }

const FONT = 'font-family:Arial,Helvetica,sans-serif'
const NAME = 'SSN Hacks'
/** Team names and reasons are typed by people, so they must never become HTML. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const p = (s: string) => `<p style="margin:0 0 16px;${FONT};font-size:16px;line-height:24px;color:#333333">${s}</p>`

/** Tables and inline styles only: Gmail and Outlook drop most other CSS. Works with images blocked. */
const layout = (site: string, heading: string, preview: string, inner: string, footer: string) =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
  + `<title>${heading}</title></head><body style="margin:0;padding:0;background:#f4f4f4">`
  + `<div style="display:none;max-height:0;overflow:hidden">${preview}</div>`
  + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center" style="padding:32px 16px">'
  + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #dddddd;border-radius:8px">'
  + '<tr><td style="padding:24px 32px;border-bottom:1px solid #dddddd"><table role="presentation" cellpadding="0" cellspacing="0"><tr>'
  + `<td><img src="${site}/email-logo.png" width="36" height="36" alt="" style="display:block;border:0"></td>`
  + `<td style="padding-left:12px;${FONT};font-size:18px;font-weight:bold;color:#000000">${NAME}</td></tr></table></td></tr>`
  + `<tr><td style="padding:32px 32px 16px"><h1 style="margin:0 0 16px;${FONT};font-size:24px;line-height:32px;color:#000000">${heading}</h1>${inner}</td></tr>`
  + `<tr><td style="padding:16px 32px 24px;border-top:1px solid #dddddd;${FONT};font-size:13px;line-height:20px;color:#595959">${footer}</td></tr>`
  + '</table></td></tr></table></body></html>'

const NO_REPLY = 'This address does not receive replies. If you need help, contact the organisers.'

export function renderEmail(m: Message, site: string) {
  const url = m.button && `${site}/${m.button.path}`
  const html = layout(site, esc(m.heading), esc(m.body[0] ?? ''), [
    ...m.body.slice(0, 1).map((s) => p(esc(s))),
    m.quote ? `<p style="margin:0 0 16px;padding:12px 16px;background:#f4f4f4;border-left:3px solid #000000;${FONT};font-size:16px;line-height:24px;color:#000000">${esc(m.quote)}</p>` : '',
    ...m.body.slice(1).map((s) => p(esc(s))),
    url ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:#000000;border-radius:6px"><a href="${url}" style="display:inline-block;padding:14px 24px;${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${esc(m.button!.label)}</a></td></tr></table>` : '',
  ].join(''), `You got this email because your team registered for ${NAME}. ${NO_REPLY}`)
  const text = [m.heading, m.body[0], m.quote && `"${m.quote}"`, ...m.body.slice(1), url && `${m.button!.label}: ${url}`, `${NAME}\n${NO_REPLY}`].filter(Boolean).join('\n\n')
  return { html, text }
}

/** Cognito sends this one itself, for a new account and for a forgotten password. {####} becomes the code. A copy lives in infra/template.yaml. */
export const codeEmailHtml = (site: string) => layout(site, 'Your code', 'Enter this code on the dashboard to continue.',
  p('Enter this code on the SSN Hacks dashboard to confirm your email or set a new password.')
  + `<p style="margin:0 0 16px;padding:20px;background:#f4f4f4;border-radius:6px;text-align:center;${FONT};font-size:32px;line-height:40px;font-weight:bold;letter-spacing:6px;color:#000000">{####}</p>`
  + p('Use it within 1 hour. Never share it: the organisers will not ask you for it.'),
  'If you did not ask for this code, you can ignore this email. This address does not receive replies.')

const round2 = (label: string) => ({ label, path: '#/round2' })
type Mail = Message & { subject: string }
export const mail = {
  selected: (team: string): Mail => ({
    subject: 'SSN Hacks: you are through to round 2', heading: 'You are through to round 2',
    body: [`Congratulations, ${team}! Your round 1 submission was selected.`,
      'Next, pick a problem statement and pay the fee to confirm your place. Slots are limited, and you will have only a few minutes to pay once you pick one, so keep your payment method ready.',
      'If booking is not open yet, check the dashboard again later.'],
    button: round2('Go to round 2'),
  }),
  notSelected: (team: string): Mail => ({
    subject: 'SSN Hacks: round 1 result', heading: 'Your round 1 result',
    body: [`Thank you for taking part, ${team}. Your team was not selected for round 2 this time.`, 'We know how much work goes into a submission, and we hope to see you at the next SSN Hacks.'],
  }),
  approved: (team: string): Mail => ({
    subject: 'SSN Hacks: payment verified, your ticket is ready', heading: 'Your place is confirmed',
    body: [`Hi ${team}, we have verified your payment and your slot is confirmed.`, 'Your QR ticket is on the dashboard. Show it at the check-in desk when you arrive.'],
    button: { label: 'Open your ticket', path: '#/ticket' },
  }),
  newReceipt: (team: string, reason: string): Mail => ({
    subject: 'SSN Hacks: please send a new receipt', heading: 'Please send a new receipt',
    body: [`Hi ${team}, we could not accept the receipt you sent. A volunteer wrote:`, 'Your slot is safe and you do not need to pay again. Upload the new PDF on the dashboard.'],
    quote: reason, button: round2('Send a new receipt'),
  }),
  rejected: (team: string, reason: string): Mail => ({
    subject: 'SSN Hacks: payment could not be verified', heading: 'We could not verify your payment',
    body: [`Hi ${team}, your payment was not verified and your slot was released. A volunteer wrote:`,
      'If you have already paid, do not pay again. Open Round 2 on the dashboard, tick "I have already paid", and send your payment ID and receipt.'],
    quote: reason, button: round2('Go to round 2'),
  }),
}
