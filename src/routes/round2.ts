import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../lib/auth.js'
import { key } from '../lib/db.js'
import { body, fail, randomId } from '../lib/http.js'
import { get, getSettings, scanType, type Hold, type ProblemStatement, type Team } from '../lib/model.js'
import { checkPdf, pdfText, receiptFlags } from '../lib/pdf.js'
import { cancelHold, confirmPayment, placeHold, placeLatePayment, releaseExpiredHolds, replaceReceipt } from '../lib/round2.js'
import { storage } from '../lib/storage.js'

export const round2 = new Hono<AppEnv>()
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '')

async function selectedTeam(sub: string) {
  const team = await get<Team>(key.team(sub))
  if (team?.round1Result !== 'selected') fail(403, 'Round 2 is only for selected teams')
  return team!
}

round2.get('/problem-statements', async (c) => {
  await selectedTeam(c.get('user').sub)
  await releaseExpiredHolds()
  const list = await scanType<ProblemStatement>('ps')
  return c.json(list.map((p) => ({ ...p, slotsLeft: Math.max(0, p.capacity - p.taken) })))
})

round2.post('/hold', async (c) => {
  const user = c.get('user')
  await selectedTeam(user.sub)
  const settings = await getSettings()
  if (!settings.round2Open) fail(410, 'Round 2 slot booking is not open')
  const { problemStatementId } = await body(c.req, z.object({ problemStatementId: z.string().min(1).max(40) }))
  const hold = await placeHold(user.sub, problemStatementId, settings.holdMinutes)
  return c.json({ holdId: hold.holdId, psId: hold.psId, expiresAt: hold.expiresAt, paymentLink: settings.paymentLink, feeAmount: settings.feeAmount }, 201)
})

round2.delete('/hold', async (c) => {
  const sub = c.get('user').sub
  const hold = await get<Hold>(key.hold(sub))
  if (!hold) fail(404, 'You have no hold')
  await cancelHold(sub, hold!)
  return c.json({ ok: true })
})

round2.post('/receipt-upload-url', async (c) => {
  const sub = c.get('user').sub
  const hold = await get<Hold>(key.hold(sub))
  const lostSlot = async () => ['released', 'rejected'].includes((await get<Team>(key.team(sub)))?.round2 ?? '')
  if (hold ? !['held', 'receipt_needed'].includes(hold.state) : !(await lostSlot())) fail(409, 'Pick a problem statement first')
  const k = `receipts/${safe(sub)}/${randomId()}.pdf`
  return c.json({ key: k, uploadUrl: await storage.uploadUrl(k), method: 'PUT', contentType: 'application/pdf', maxBytes: 10 * 1024 * 1024 })
})

const payment = {
  paymentId: z.string().trim().regex(/^[A-Za-z0-9_\- ]{6,40}$/, 'payment ID looks wrong (6-40 letters or digits)'),
  receiptKey: z.string().min(1),
}
/** Checks the uploaded receipt and reads its text for the volunteers. */
async function readReceipt(sub: string, b: { paymentId: string; receiptKey: string }) {
  if (!b.receiptKey.startsWith(`receipts/${safe(sub)}/`)) fail(403, 'receiptKey: not your upload')
  const file = await storage.read(b.receiptKey)
  const problem = checkPdf(file)
  if (problem === 'missing') fail(422, 'receiptKey: upload the receipt first')
  if (problem === 'too_large') fail(422, 'receiptKey: receipt must be 10 MB or less')
  if (problem === 'not_pdf') fail(422, 'receiptKey: receipt must be a PDF file')
  const text = await pdfText(file!.bytes)
  return { text, flags: receiptFlags(text, b.paymentId, (await getSettings()).feeAmount) }
}

round2.post('/confirm', async (c) => {
  const sub = c.get('user').sub
  const b = await body(c.req, z.object({ holdId: z.string().min(1), ...payment }))
  await confirmPayment(sub, b.holdId, b.paymentId, b.receiptKey, await readReceipt(sub, b))
  return c.json({ ok: true, state: 'pending_verification' })
})

// Paid, but the slot was released or the receipt rejected. Works after booking closes too: the money is already in.
round2.post('/late', async (c) => {
  const sub = c.get('user').sub
  await selectedTeam(sub)
  const b = await body(c.req, z.object({ problemStatementId: z.string().min(1).max(40), ...payment }))
  await placeLatePayment(sub, b.problemStatementId, b.paymentId, b.receiptKey, await readReceipt(sub, b))
  return c.json({ ok: true, state: 'pending_verification' })
})

// A volunteer asked for a better receipt. The slot was kept.
round2.post('/receipt', async (c) => {
  const sub = c.get('user').sub
  const hold = await get<Hold>(key.hold(sub))
  if (hold?.state !== 'receipt_needed') fail(409, 'No new receipt is needed right now')
  const b = await body(c.req, z.object(payment))
  await replaceReceipt(sub, hold!, b.paymentId, b.receiptKey, await readReceipt(sub, b))
  return c.json({ ok: true, state: 'pending_verification' })
})
