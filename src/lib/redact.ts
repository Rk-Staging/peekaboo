// URL redaction used by the main-world hook. Pure, so it is unit-tested.

/** Analytics, ads and session-replay hosts whose query strings identify the visitor (client id, session id, screen). */
export const ANALYTICS_HOSTS = [
  'google-analytics.com',
  'analytics.google.com',
  'googletagmanager.com',
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'facebook.com',
  'facebook.net',
  'hotjar.com',
  'hotjar.io',
  'segment.io',
  'segment.com',
  'mixpanel.com',
  'amplitude.com',
  'clarity.ms',
  'bat.bing.com',
  'ads.linkedin.com',
  'analytics.tiktok.com',
  'heapanalytics.com',
  'fullstory.com',
  'mouseflow.com',
  'newrelic.com',
  'nr-data.net',
]

export function isAnalyticsHost(host: string): boolean {
  const name = host.toLowerCase().replace(/:\d+$/, '')
  return ANALYTICS_HOSTS.some((domain) => name === domain || name.endsWith(`.${domain}`))
}

const SECRET_PARAM = /token|password|passwd|secret|key|auth|session|code|signature/i

/**
 * Removes URL credentials, replaces token-like query values with REDACTED, and drops the whole query
 * (and fragment) for analytics hosts while keeping the path. Capped at 500 characters.
 */
export function redactUrl(raw: string, base: string): string {
  try {
    const url = new URL(raw, base)
    if (url.username || url.password) {
      url.username = ''
      url.password = ''
    }
    if (isAnalyticsHost(url.host)) {
      url.search = ''
      url.hash = ''
    } else {
      for (const key of [...url.searchParams.keys()]) {
        if (SECRET_PARAM.test(key)) url.searchParams.set(key, 'REDACTED')
      }
    }
    return url.href.slice(0, 500)
  } catch {
    return String(raw).slice(0, 500)
  }
}
