import { extractText, getDocumentProxy } from 'unpdf'
import { MAX_PDF_BYTES } from './storage.js'

export type PdfProblem = 'missing' | 'too_large' | 'not_pdf'

/** Checks the real bytes, not the file name: a PDF starts with "%PDF-". */
export function checkPdf(file: { size: number; bytes: Uint8Array } | null): PdfProblem | null {
  if (!file) return 'missing'
  if (file.size > MAX_PDF_BYTES) return 'too_large'
  const head = Buffer.from(file.bytes.subarray(0, 5)).toString('latin1')
  return head === '%PDF-' ? null : 'not_pdf'
}

export async function pdfText(bytes: Uint8Array): Promise<string> {
  try {
    const doc = await getDocumentProxy(new Uint8Array(bytes))
    const { text } = await extractText(doc, { mergePages: true })
    return text
  } catch {
    return ''
  }
}

export interface ReceiptFlags {
  noText: boolean // probably a screenshot turned into a PDF
  paymentIdNotFound: boolean
  amountNotFound: boolean
}

export function receiptFlags(text: string, paymentId: string, amount: number | null): ReceiptFlags {
  const flat = text.replace(/\s+/g, '')
  const noText = flat.length < 20
  const amountNotFound =
    amount != null && !new RegExp(`(?<![\\d,.])${amount.toLocaleString('en-IN').replace(/,/g, ',?')}(\\.00)?\\b`).test(text)
  return { noText, paymentIdNotFound: !flat.toLowerCase().includes(paymentId.replace(/\s+/g, '').toLowerCase()), amountNotFound }
}
