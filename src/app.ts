import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { requireUser, type AppEnv } from './lib/auth.js'

export function createApp(opts: { devAuth: boolean }) {
  const app = new Hono<AppEnv>()

  app.get('/health', (c) => c.json({ ok: true }))

  const authed = new Hono<AppEnv>()
  authed.use('*', requireUser(opts))
  authed.get('/me', (c) => c.json({ user: c.get('user') }))
  app.route('/', authed)

  app.onError((err, c) => {
    if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
    console.error(err)
    return c.json({ error: 'Internal error' }, 500)
  })
  app.notFound((c) => c.json({ error: 'Not found' }, 404))
  return app
}
