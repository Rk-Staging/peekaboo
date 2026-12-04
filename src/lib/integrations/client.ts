import { IntegrationError } from './types'

const TIMEOUT_MS = 30_000

function retryAfter(response: Response): number {
  const raw = response.headers.get('retry-after')
  if (!raw) return 0
  const seconds = Number(raw)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const at = Date.parse(raw)
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 0
}

/** Turns an HTTP failure into a message a tester can act on. The body is never echoed (it may repeat a header). */
export function errorFor(status: number, label: string, waitMs = 0): IntegrationError {
  if (status === 401) return new IntegrationError('auth', `${label} rejected the token. Reconnect it in Settings.`, status)
  if (status === 403) return new IntegrationError('forbidden', `The token has no permission to write issues in ${label}.`, status)
  if (status === 404) return new IntegrationError('notfound', `${label} could not find that project, repository or list. Check the destination in Settings.`, status)
  if (status === 429) return new IntegrationError('retry', `${label} is rate limiting. Try again later or queue it.`, status, waitMs || 60_000)
  if (status >= 500) return new IntegrationError('retry', `${label} is having trouble (${status}). Try again later or queue it.`, status, waitMs)
  return new IntegrationError('invalid', `${label} refused the request (${status}).`, status)
}

/**
 * fetch with a timeout and safe errors. Never logs: the Authorization header and the token stay out of
 * the console, exports and test artifacts. Returns parsed JSON, or text when the body is not JSON.
 */
export async function request<T = unknown>(label: string, url: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(url, { ...init, signal: controller.signal, credentials: 'omit', cache: 'no-store' })
  } catch {
    throw new IntegrationError('offline', `You're offline or ${label} cannot be reached. Queue it to send when you're back.`)
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) throw errorFor(response.status, label, retryAfter(response))
  const text = await response.text()
  if (!text) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    return text as T
  }
}

export function basic(user: string, secret: string): string {
  const bytes = new TextEncoder().encode(`${user}:${secret}`)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `Basic ${btoa(binary)}`
}

export function blobToBase64(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer)
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(binary)
  })
}
