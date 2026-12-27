import type { MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'

export const ROLES = ['participant', 'reviewer', 'volunteer', 'admin'] as const
export type Role = (typeof ROLES)[number]

export interface User {
  sub: string
  email: string
  roles: Role[]
}

export type AppEnv = {
  Bindings: {
    // Provided by @hono/aws-lambda. API Gateway's JWT authorizer has already
    // verified the Cognito token; we only read the verified claims.
    requestContext?: { authorizer?: { jwt?: { claims?: Record<string, unknown> } } }
  }
  Variables: { user: User }
}

/** Cognito puts groups in `cognito:groups`, as an array or as "[a b]" text depending on the token path. */
export function parseGroups(raw: unknown): Role[] {
  let list: string[] = []
  if (Array.isArray(raw)) list = raw.map(String)
  else if (typeof raw === 'string') list = raw.replace(/^\[|\]$/g, '').split(/[\s,]+/).filter(Boolean)
  const roles = list.filter((g): g is Role => (ROLES as readonly string[]).includes(g))
  return roles.length ? roles : ['participant']
}

export function userFromClaims(claims: Record<string, unknown>): User {
  const sub = typeof claims.sub === 'string' ? claims.sub : ''
  if (!sub) throw new HTTPException(401, { message: 'Not signed in' })
  return { sub, email: typeof claims.email === 'string' ? claims.email : '', roles: parseGroups(claims['cognito:groups']) }
}

export const requireUser = (opts: { devAuth: boolean }): MiddlewareHandler<AppEnv> => async (c, next) => {
  const claims = c.env?.requestContext?.authorizer?.jwt?.claims
  if (claims) {
    c.set('user', userFromClaims(claims))
  } else if (opts.devAuth && c.req.header('x-dev-user')) {
    // Local only: "x-dev-user: <sub>|<email>|<role,role>"
    const [sub = '', email = '', roles = ''] = c.req.header('x-dev-user')!.split('|')
    c.set('user', userFromClaims({ sub, email, 'cognito:groups': roles.split(',') }))
  } else {
    throw new HTTPException(401, { message: 'Not signed in' })
  }
  await next()
}

export const requireRole = (...allowed: Role[]): MiddlewareHandler<AppEnv> => async (c, next) => {
  const user = c.get('user')
  if (!user.roles.some((r) => allowed.includes(r) || r === 'admin')) {
    throw new HTTPException(403, { message: 'Not allowed' })
  }
  await next()
}
