import { createHmac, timingSafeEqual } from 'node:crypto'
import { config } from '../config.js'

const b64 = (s: string) => Buffer.from(s).toString('base64url')
const mac = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest('base64url')

/** `<payload>.<hmac>` token. Payload is JSON, base64url. Optional expiry in ms since epoch. */
export function signToken(data: Record<string, unknown>, secret = config.signingSecret): string {
  const payload = b64(JSON.stringify(data))
  return `${payload}.${mac(payload, secret)}`
}

export function verifyToken<T = Record<string, unknown>>(token: string, secret = config.signingSecret): T | null {
  const [payload, sig] = token.trim().split('.')
  if (!payload || !sig) return null
  const want = Buffer.from(mac(payload, secret))
  const got = Buffer.from(sig)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as T & { exp?: number }
    if (typeof data.exp === 'number' && Date.now() > data.exp) return null
    return data
  } catch {
    return null
  }
}
