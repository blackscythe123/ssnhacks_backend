import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'

// Decision: the x-dev-user login bypass exists only for local development.
describe('dev login bypass', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules() })

  it('dev_bypass_is_ignored_when_devAuth_is_off', async () => {
    const res = await createApp({ devAuth: false }).request('/me', { headers: { 'x-dev-user': 'u1|a@b.c|admin' } })
    expect(res.status).toBe(401)
  })

  it('dev_bypass_can_never_turn_on_outside_the_local_stage', async () => {
    vi.stubEnv('DEV_AUTH', '1')
    vi.stubEnv('STAGE', 'prod')
    const { config } = await import('../src/config.js')
    expect(config.devAuth).toBe(false)
  })

  it('dev_bypass_works_locally_when_enabled', async () => {
    const res = await createApp({ devAuth: true }).request('/me', { headers: { 'x-dev-user': 'u1|a@b.c|volunteer' } })
    expect(res.status).toBe(200)
  })
})
