import { createApp } from '../src/app.js'

export const app = createApp({ devAuth: true, allowedOrigins: ['http://localhost:5173'] })

export const as = (sub: string, roles = 'participant', email = `${sub}@test.dev`) => ({ 'x-dev-user': `${sub}|${email}|${roles}` })

export async function call(who: Record<string, string>, method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: { ...who, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json: any = null
  try { json = JSON.parse(text) } catch { json = text }
  return { status: res.status, json }
}

/** Upload bytes to a URL the API handed out (local stand-in for S3). */
export async function upload(url: string, bytes: Uint8Array) {
  const u = new URL(url)
  return app.request(u.pathname + u.search, { method: 'PUT', body: bytes as unknown as BodyInit })
}

/** Smallest valid one-page PDF whose text layer contains `text`. */
export function makePdf(text: string): Uint8Array {
  const esc = text.replace(/[()\\]/g, (m) => `\\${m}`)
  const stream = `BT /F1 12 Tf 40 700 Td (${esc}) Tj ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

export const member = (n: string) => ({ name: `Member ${n}`, email: `${n}@test.dev`, phone: '9876543210', college: 'SSN', year: '3' })
