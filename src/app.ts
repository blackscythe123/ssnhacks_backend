import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'
import { requireUser, type AppEnv } from './lib/auth.js'
import { LocalStorage, MAX_PDF_BYTES, storage } from './lib/storage.js'
import { participant } from './routes/participant.js'
import { round2 } from './routes/round2.js'
import { admin, checkin, review, verify } from './routes/staff.js'

export function createApp(opts: { devAuth: boolean; allowedOrigins?: string[] }) {
  const app = new Hono<AppEnv>()
  const origins = opts.allowedOrigins ?? (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173').split(',')
  app.use('*', cors({ origin: origins, allowHeaders: ['authorization', 'content-type', 'x-dev-user'], allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], maxAge: 600 }))

  app.get('/health', (c) => c.json({ ok: true }))

  // Local stand-in for S3 presigned URLs. Only exists when files are stored on disk.
  if (storage instanceof LocalStorage) {
    const local = storage
    app.put('/local-files', async (c) => {
      const k = local.check(c.req.query('t') ?? '', 'put')
      if (!k) return c.json({ error: 'Link expired or invalid' }, 403)
      const buf = new Uint8Array(await c.req.arrayBuffer())
      if (buf.byteLength > MAX_PDF_BYTES) return c.json({ error: 'File too large' }, 413)
      await local.write(k, buf)
      return c.body(null, 200)
    })
    app.get('/local-files', async (c) => {
      const k = local.check(c.req.query('t') ?? '', 'get')
      if (!k) return c.json({ error: 'Link expired or invalid' }, 403)
      return c.body(new Uint8Array(await local.get(k)), 200, { 'content-type': 'application/pdf' })
    })
  }

  const authed = new Hono<AppEnv>()
  authed.use('*', requireUser(opts))
  authed.route('/', participant)
  authed.route('/round2', round2)
  authed.route('/review', review)
  authed.route('/admin', admin)
  authed.route('/verify', verify)
  authed.route('/checkin', checkin)
  app.route('/', authed)

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
    console.error(err)
    if (/Throttling|ProvisionedThroughput|RequestLimitExceeded/.test(err.name)) return c.json({ error: 'The server is very busy. Please try again in a moment' }, 503)
    return c.json({ error: 'Internal error' }, 500)
  })
  app.notFound((c) => c.json({ error: 'Not found' }, 404))
  return app
}
