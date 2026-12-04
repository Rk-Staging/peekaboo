import type { ConsoleEntry, EnvironmentInfo, Severity } from './types'

export const SEVERITIES: Severity[] = ['low', 'medium', 'high', 'critical']

export function severityLabel(severity: Severity): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1)
}

export function numberedSteps(value: string): string {
  const lines = value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^\d+[.)]\s*/, ''))
  if (!lines.length) return ''
  return lines.map((line, index) => `${index + 1}. ${line}`).join('\n')
}

export function stepsFromEntries(steps: { text: string }[]): string {
  if (!steps.length) return ''
  return steps.map((step, index) => `${index + 1}. ${step.text}`).join('\n')
}

export function formatStamp(timestamp: number): string {
  return new Date(timestamp).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'report'
}

export function pageLabel(url: string | undefined): string {
  if (!url) return 'No page selected'
  try {
    const parsed = new URL(url)
    const path = parsed.pathname === '/' ? '' : parsed.pathname
    const label = `${parsed.host}${path}`
    return label.length > 52 ? `${label.slice(0, 50)}…` : label
  } catch {
    return url.slice(0, 52)
  }
}

export function isWebUrl(url: string | undefined): boolean {
  return !!url && /^https?:\/\//i.test(url)
}

export function errorCount(entries: ConsoleEntry[]): number {
  return entries.filter((entry) => entry.level === 'error' || entry.level === 'rejection').length
}

export function failedCount(entries: { failed: boolean }[]): number {
  return entries.filter((entry) => entry.failed).length
}

/** Short outcome for a network row: status code, or why there is none. */
export function networkOutcome(entry: { status: number; reason?: 'http' | 'error' | 'abort' | 'timeout' }): string {
  if (entry.reason === 'abort') return 'aborted'
  if (entry.reason === 'timeout') return 'timeout'
  if (entry.reason === 'error') return 'network error'
  return entry.status ? String(entry.status) : entry.reason ? 'no response' : 'failed'
}

/**
 * What to suggest as the title and Actual. In order: the first failed network call; else an uncaught error
 * thrown by a script from the page's own origin; else an unhandled promise rejection. Never a warning or a
 * console.error a library logged (third-party widgets are noisy). Null means "leave it for the tester".
 */
export function defaultProblem(
  network: { method: string; url: string; status: number; failed: boolean; reason?: 'http' | 'error' | 'abort' | 'timeout' }[],
  logs: ConsoleEntry[],
  pageUrl: string,
): string | null {
  const failed = network.find((entry) => entry.failed)
  if (failed) {
    let where = failed.url
    try {
      const url = new URL(failed.url)
      where = url.origin === new URL(pageUrl).origin ? url.pathname : `${url.host}${url.pathname}`
    } catch {
      /* keep the raw URL */
    }
    return `${failed.method} ${where} failed (${networkOutcome(failed)})`
  }
  let origin = ''
  try {
    origin = new URL(pageUrl).origin
  } catch {
    origin = ''
  }
  const own = logs.find((entry) => entry.uncaught && entry.level === 'error' && !!origin && entry.source === origin && !/^Script error\.?$/.test(entry.message))
  if (own) return own.message
  const rejection = logs.find((entry) => entry.uncaught && entry.level === 'rejection')
  return rejection ? rejection.message : null
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function browserName(userAgent: string): string {
  const edge = userAgent.match(/Edg\/([\d.]+)/)
  if (edge) return `Edge ${edge[1]}`
  const firefox = userAgent.match(/Firefox\/([\d.]+)/)
  if (firefox) return `Firefox ${firefox[1]}`
  const chrome = userAgent.match(/Chrome\/([\d.]+)/)
  if (chrome) return `Chrome ${chrome[1]}`
  const safari = userAgent.match(/Version\/([\d.]+).*Safari/)
  if (safari) return `Safari ${safari[1]}`
  return 'Browser'
}

export function platformName(userAgent: string, platform: string): string {
  if (/Android/i.test(userAgent)) return 'Android'
  if (/CrOS/i.test(userAgent)) return 'ChromeOS'
  if (/iPhone|iPad|iOS/i.test(userAgent)) return 'iOS'
  if (/Mac/i.test(platform) || /Mac OS/i.test(userAgent)) return 'macOS'
  if (/Win/i.test(platform)) return 'Windows'
  if (/Linux/i.test(platform)) return 'Linux'
  return platform || 'Unknown OS'
}

/** Extra environment lines for the panel, Markdown, PDF and HTML. Key names only. */
export function environmentDetails(env: EnvironmentInfo | null): { label: string; value: string }[] {
  if (!env) return []
  const rows: { label: string; value: string }[] = []
  if (env.environmentLabel) rows.push({ label: 'Environment', value: env.environmentLabel.name })
  if (env.zoom != null) rows.push({ label: 'Zoom', value: `${Math.round(env.zoom * 100)}%` })
  if (env.locale) rows.push({ label: 'Locale', value: env.locale })
  if (env.colorScheme) rows.push({ label: 'Color scheme', value: env.colorScheme })
  if (env.storageKeysUnavailable) {
    rows.push({ label: 'Storage keys', value: 'Storage keys unavailable' })
  } else if (env.cookieKeys || env.localStorageKeys || env.sessionStorageKeys) {
    const list = (keys?: string[]) => (keys?.length ? keys.join(', ') : 'none')
    rows.push({ label: 'Cookie names', value: `${list(env.cookieKeys)} (names only; HttpOnly cookies are not listed)` })
    rows.push({ label: 'localStorage keys', value: `${list(env.localStorageKeys)} (names only)` })
    rows.push({ label: 'sessionStorage keys', value: `${list(env.sessionStorageKeys)} (names only)` })
  }
  return rows
}

export function uniqueName(base: string, ext: string, existing: string[]): string {
  let name = `${base}.${ext}`
  let index = 2
  while (existing.includes(name)) {
    name = `${base}-${index}.${ext}`
    index += 1
  }
  return name
}

export function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-')
}

export function clip(value: string, max: number): string {
  const trimmed = value.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

/** A short step text for a same-page navigation: a readable page name from the route, plus the route itself. The full URL stays in the report's URL field. */
export function navLabel(url: string): string {
  let route = ''
  try {
    const parsed = new URL(url)
    route = parsed.hash.startsWith('#/') ? parsed.hash.slice(1) : parsed.pathname
  } catch {
    route = url
  }
  const path = route.split(/[?#]/)[0]
  const word = path.split('/').find((part) => /[a-z]/i.test(part)) ?? ''
  const name = word
    .replace(/[-_]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 3)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
  const shown = path.length > 32 ? `${path.slice(0, 31)}…` : path
  const prefix = route.startsWith('/') && !url.includes('#/') ? '' : '#'
  return name ? `Navigated to "${name}" (${prefix}${shown.replace(/^#/, '')})` : `Navigated to the start page`
}
