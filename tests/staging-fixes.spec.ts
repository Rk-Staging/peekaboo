import { test, expect } from '@playwright/test'
import { isAnalyticsHost, redactUrl } from '../src/lib/redact'
import { defaultProblem, navLabel } from '../src/shared/format'
import type { ConsoleEntry } from '../src/shared/types'

const page = 'https://erp.example.com/#/orders'

test('analytics and ad beacons lose their query string but keep the path', () => {
  expect(redactUrl('https://www.google-analytics.com/g/collect?v=2&cid=123.456&sid=789&sr=1920x1080', page)).toBe('https://www.google-analytics.com/g/collect')
  expect(redactUrl('https://region1.analytics.google.com/g/collect?cid=1', page)).toBe('https://region1.analytics.google.com/g/collect')
  expect(redactUrl('https://www.googletagmanager.com/gtag/js?id=G-ABC#x', page)).toBe('https://www.googletagmanager.com/gtag/js')
  expect(redactUrl('https://stats.g.doubleclick.net/j/collect?cid=1', page)).toBe('https://stats.g.doubleclick.net/j/collect')
  expect(redactUrl('https://www.facebook.com/tr/?id=1&ev=PageView', page)).toBe('https://www.facebook.com/tr/')
  expect(redactUrl('https://in.hotjar.com/api/v2/client/sites/1?uid=abc', page)).toBe('https://in.hotjar.com/api/v2/client/sites/1')
  expect(redactUrl('https://api.segment.io/v1/t?anonymousId=x', page)).toBe('https://api.segment.io/v1/t')
  expect(isAnalyticsHost('notgoogle-analytics.com')).toBe(false)
  expect(isAnalyticsHost('www.google-analytics.com:443')).toBe(true)
})

test('own URLs keep their query; token-like values and credentials are still removed', () => {
  expect(redactUrl('/api/orders?page=2&access_token=abc', page)).toBe('https://erp.example.com/api/orders?page=2&access_token=REDACTED')
  expect(redactUrl('https://user:pw@erp.example.com/x?q=1', page)).toBe('https://erp.example.com/x?q=1')
})

const log = (level: ConsoleEntry['level'], message: string, extra: Partial<ConsoleEntry> = {}): ConsoleEntry => ({ level, message, at: 1, ...extra })

test('navigation steps show a page name and a short route, never the full URL', () => {
  expect(navLabel('https://erp.example.com/#/zero-touch-invoice-details-9999999999?x=1')).toBe(
    'Navigated to "Zero Touch Invoice" (#/zero-touch-invoice-details-999…)',
  )
  expect(navLabel('https://erp.example.com/orders/12')).toBe('Navigated to "Orders" (/orders/12)')
  expect(navLabel('https://erp.example.com/')).toBe('Navigated to the start page')
})

test('default title: failed call first, then own-origin uncaught error, then rejection, never a warning', () => {
  const warn = log('warn', 'CKEditor: license key missing')
  const libraryError = log('error', 'third-party widget logged this')
  const thirdParty = log('error', 'cdn boom', { uncaught: true, source: 'https://cdn.ckeditor.com' })
  const own = log('error', 'TypeError: total is undefined', { uncaught: true, source: 'https://erp.example.com' })
  const rejection = log('rejection', 'Error: save failed', { uncaught: true })
  const failed = { method: 'POST', url: 'https://erp.example.com/api/orders', status: 500, failed: true, reason: 'http' as const }
  const ok = { method: 'GET', url: 'https://erp.example.com/api/me', status: 200, failed: false }
  expect(defaultProblem([ok, failed], [warn, own], page)).toBe('POST /api/orders failed (500)')
  expect(defaultProblem([{ ...failed, url: 'https://api.other.com/x', status: 0, reason: 'error' }], [], page)).toBe('POST api.other.com/x failed (network error)')
  expect(defaultProblem([ok], [warn, libraryError, thirdParty, own], page)).toBe('TypeError: total is undefined')
  expect(defaultProblem([ok], [warn, thirdParty, rejection], page)).toBe('Error: save failed')
  expect(defaultProblem([ok], [warn, libraryError, thirdParty, log('error', 'Script error.', { uncaught: true, source: 'https://erp.example.com' })], page)).toBeNull()
})
