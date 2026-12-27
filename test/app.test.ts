import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { parseGroups } from '../src/lib/auth.js'

const gatewayEnv = (claims: Record<string, unknown>) => ({ requestContext: { authorizer: { jwt: { claims } } } })

describe('api skeleton', () => {
  const app = createApp({ devAuth: false })

  it('health_check_answers_without_login', async () => {
    const res = await app.request('/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('signed_out_requests_get_401', async () => {
    expect((await app.request('/me')).status).toBe(401)
  })

  it('verified_gateway_claims_become_the_user', async () => {
    const res = await app.request('/me', {}, gatewayEnv({ sub: 'u1', email: 'a@b.c', 'cognito:groups': '[reviewer volunteer]' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: { sub: 'u1', email: 'a@b.c', roles: ['reviewer', 'volunteer'] } })
  })

  it('unknown_routes_reveal_nothing_until_signed_in_then_404', async () => {
    expect((await app.request('/nope')).status).toBe(401)
    const res = await app.request('/nope', {}, gatewayEnv({ sub: 'u1' }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found' })
  })
})

describe('parseGroups', () => {
  it('users_with_no_group_are_participants', () => expect(parseGroups(undefined)).toEqual(['participant']))
  it('reads_array_form', () => expect(parseGroups(['admin'])).toEqual(['admin']))
  it('ignores_unknown_groups', () => expect(parseGroups('[hacker admin]')).toEqual(['admin']))
})
