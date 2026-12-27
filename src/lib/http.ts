import { HTTPException } from 'hono/http-exception'
import type { ZodType } from 'zod'

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 410 | 422 | 429, message: string): never => {
  throw new HTTPException(status, { message })
}

export async function body<T>(req: { json(): Promise<unknown> }, schema: ZodType<T>): Promise<T> {
  let raw: unknown
  try { raw = await req.json() } catch { fail(400, 'Body must be JSON') }
  const r = schema.safeParse(raw)
  if (!r.success) {
    const issue = r.error.issues[0]
    fail(422, `${issue?.path.join('.') || 'body'}: ${issue?.message ?? 'invalid'}`)
  }
  return r.data as T
}

export const isCancelled = (e: unknown): e is { CancellationReasons?: { Code?: string }[] } =>
  (e as { name?: string }).name === 'TransactionCanceledException'

/** Index of the first transaction item whose condition failed, or -1. */
export const failedIndex = (e: { CancellationReasons?: { Code?: string }[] }) =>
  (e.CancellationReasons ?? []).findIndex((r) => r.Code === 'ConditionalCheckFailed')

export const randomId = () => crypto.randomUUID().replace(/-/g, '')
