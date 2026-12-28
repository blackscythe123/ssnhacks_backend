import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { codeEmailHtml, mail, renderEmail } from '../src/lib/email-template.js'

const SITE = 'https://dash.test'
const all = [mail.selected('A'), mail.notSelected('A'), mail.approved('A'), mail.newReceipt('A', 'Blurry'), mail.rejected('A', 'No match')]
const htmls = [...all.map((m) => renderEmail(m, SITE).html), codeEmailHtml(SITE)]

describe('emails', () => {
  it('a_team_name_or_reason_can_never_add_html_to_an_email', () => {
    const { html } = renderEmail(mail.rejected('<img src=x>', '<a href="http://bad.test">pay</a>'), SITE)
    expect(html).not.toMatch(/<img src=x|<a href="http:\/\/bad/)
  })
  it('every_email_also_has_plain_text_with_the_same_message_and_link', () => {
    for (const m of all) {
      const { text } = renderEmail(m, SITE)
      for (const s of [m.heading, ...m.body, m.quote ?? '']) expect(text).toContain(s)
      if (m.button) expect(text).toContain(`${SITE}/${m.button.path}`)
    }
  })
  it('every_email_button_opens_a_page_the_dashboard_has', () => {
    const app = readFileSync('web/src/App.tsx', 'utf8')
    for (const m of all) if (m.button) expect(app).toContain(`case '${m.button.path.slice(1)}'`)
    expect(mail.approved('A').button!.path).toBe('#/ticket')
  })
  it('emails_use_only_black_white_and_grey', () => {
    for (const h of htmls) for (const [, r, g, b] of h.matchAll(/(?<!&)#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})\b/g)) expect([g, b]).toEqual([r, r])
  })
  it('emails_have_no_dashes_or_emojis', () => { for (const h of htmls) expect(h).not.toMatch(/[\u2013\u2014\p{Extended_Pictographic}]/u) })
  it('the_logo_in_emails_is_a_file_the_dashboard_serves', () => {
    for (const h of htmls) expect(h).toContain(`${SITE}/email-logo.png`)
    expect(existsSync('web/public/email-logo.png')).toBe(true)
  })
  it('the_code_email_in_the_aws_template_matches_the_code_and_fits_cognito', () => {
    const html = codeEmailHtml('${Site}')
    expect(readFileSync('infra/template.yaml', 'utf8')).toContain(`'${html}'`)
    expect(html.match(/\{####\}/g)).toHaveLength(1)
    expect(html).not.toContain("'")
    expect(html.length).toBeLessThan(15_000)
  })
  it('a_full_batch_of_300_emails_fits_in_one_background_job', () => {
    const e = { to: 'x'.repeat(100), ...mail.rejected('T'.repeat(80), 'r'.repeat(500)) }
    expect(JSON.stringify(Array(300).fill(e)).length).toBeLessThan(1_000_000)
  })
})
