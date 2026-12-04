import type { BannerRule } from '../shared/types'

export const BANNER_KEY = 'peekaboo.banners'

const MAX_PATTERN = 200

/**
 * `*` wildcard match in linear time (no regular expression, so no backtracking blow-up).
 * Case-insensitive. The classic two-pointer algorithm: remember the last `*` and retry from there.
 */
export function globMatch(glob: string, subject: string): boolean {
  const p = glob.toLowerCase()
  const s = subject.toLowerCase()
  let pi = 0
  let si = 0
  let star = -1
  let mark = 0
  while (si < s.length) {
    if (pi < p.length && p[pi] !== '*' && p[pi] === s[si]) {
      pi += 1
      si += 1
    } else if (pi < p.length && p[pi] === '*') {
      star = pi
      mark = si
      pi += 1
    } else if (star !== -1) {
      pi = star + 1
      mark += 1
      si = mark
    } else {
      return false
    }
  }
  while (pi < p.length && p[pi] === '*') pi += 1
  return pi === p.length
}

/**
 * Glob match for URL patterns. Only `*` is special (any characters). No regular expressions are built
 * from user input, so a pattern cannot stall the page.
 *
 *  - `staging.shop.com` or `*.shop.com` (no slash): matches the host (with port) on any path
 *  - `127.0.0.1:8731/*`, `staging.shop.com/admin*`: matches host + path (+ query)
 *  - `https://prod.shop.com/admin*`: matches the full URL
 */
export function matchPattern(pattern: string, url: string): boolean {
  const glob = pattern.trim()
  if (!glob || glob.length > MAX_PATTERN) return false
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  let subject: string
  if (/^https?:\/\//i.test(glob)) subject = parsed.href
  else if (glob.includes('/')) subject = parsed.host + parsed.pathname + parsed.search
  else subject = parsed.host
  return globMatch(glob, subject)
}

/** First enabled rule that matches wins. */
export function matchBanner(rules: BannerRule[], url: string): BannerRule | null {
  return rules.find((rule) => rule.enabled && matchPattern(rule.pattern, url)) ?? null
}

export function parseBanners(raw: unknown): BannerRule[] {
  if (!Array.isArray(raw)) return []
  const out: BannerRule[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    if (typeof r.name !== 'string' || typeof r.pattern !== 'string') continue
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
      name: r.name.slice(0, 40),
      color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#f59e0b',
      pattern: r.pattern.slice(0, MAX_PATTERN),
      enabled: r.enabled !== false,
    })
  }
  return out.slice(0, 50)
}
