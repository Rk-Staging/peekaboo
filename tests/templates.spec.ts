import { test, expect } from '@playwright/test'
import { matchBanner, matchPattern, parseBanners } from '../src/lib/banner'
import { assertSyncSafe, fromChunks, normalizeSettings, toChunks, SYNC_TOTAL_LIMIT } from '../src/lib/settings'
import { EMPTY_STORE, exportTemplatesJson, importTemplatesJson, parseStore, templateForUrl } from '../src/lib/templates'
import { buildMarkdown } from '../src/shared/markdown'
import { DEFAULT_BODY, parseTemplate, renderTemplate, sanitizeFieldId } from '../src/shared/template'
import { escapeHtml } from '../src/lib/html-report'
import type { ReportInput, Template } from '../src/shared/types'

const input: ReportInput = {
  title: 'Pay fails',
  severity: 'high',
  steps: '1. open\n2. pay',
  expected: 'ok',
  actual: 'boom',
  url: 'http://127.0.0.1:8731/checkout',
  environment: null,
  console: [{ level: 'error', message: 'declined', at: 1 }],
  network: [],
  createdAt: Date.UTC(2026, 0, 2, 3, 4),
  attachmentNames: [],
}

const preset: Template = {
  id: 't1',
  name: 'QA',
  body: '# {{title}}\nModule: {{field.module}}\nUnknown: {{nope}}\n',
  fields: [{ id: 'module', label: 'Module', type: 'select', required: true, options: ['Checkout', 'Cart'] }],
  urlPattern: '127.0.0.1:8731/*',
}

test.describe('templates', () => {
  test('default template keeps the V1 Markdown sections', () => {
    const md = buildMarkdown(input)
    for (const part of ['# Pay fails', '- **Severity:** High', '## Steps to reproduce', '1. open', '## Expected', '## Actual', '## Console', '- **error** — declined', '## Network', '_No network requests captured._', '## Attachments']) {
      expect(md).toContain(part)
    }
    expect(md.endsWith('_Captured locally with Peekaboo. This report was not uploaded._\n')).toBe(true)
    expect(DEFAULT_BODY).toContain('{{console}}')
  })

  test('unknown placeholders stay visible in a preview and vanish in an export', () => {
    expect(renderTemplate('a {{x}} b', {}, 'preview')).toBe('a {{x}} b')
    expect(renderTemplate('a {{x}} b', {}, 'export')).toBe('a  b')
    expect(renderTemplate('{{a}}', { a: '{{b}}', b: 'no' }, 'export')).toBe('{{b}}') // values are never expanded twice
  })

  test('a custom preset renders its field value', () => {
    const md = buildMarkdown({ ...input, template: preset, customFields: { module: 'Checkout' } })
    expect(md).toContain('Module: Checkout')
    expect(md).not.toContain('{{')
  })

  test('field ids are sanitized and bad templates are rejected', () => {
    expect(sanitizeFieldId('9 Test case id!')).toBe('Test_case_id')
    expect(sanitizeFieldId('x'.repeat(50))).toHaveLength(32)
    expect(parseTemplate({ name: '', body: 'x' })).toBeNull()
    expect(parseTemplate({ name: 'a', body: 'x'.repeat(20_001) })).toBeNull()
    expect(parseTemplate({ name: 'a', body: 'x', fields: [{ id: 'a', label: 'A', type: 'script' }] })).toBeNull()
    expect(parseTemplate({ name: 'a', body: 'x', fields: [{ id: 'a', label: 'A', type: 'text' }, { id: 'a', label: 'B', type: 'text' }] })).toBeNull()
  })

  test('export then import restores the preset; garbage changes nothing', () => {
    const store = { ...EMPTY_STORE, items: [preset] }
    const result = importTemplatesJson(exportTemplatesJson(store), EMPTY_STORE)
    expect('store' in result && result.store.items[0]).toMatchObject({ name: 'QA', body: preset.body })
    expect('store' in result && result.store.items[0].fields[0]).toMatchObject({ id: 'module', required: true })
    expect(importTemplatesJson('not json', store)).toHaveProperty('error')
    expect(importTemplatesJson('{"hello":1}', store)).toHaveProperty('error')
    expect(importTemplatesJson(JSON.stringify({ peekaboo: 'templates', templates: [{ name: 'x' }] }), store)).toHaveProperty('error')
    const again = importTemplatesJson(exportTemplatesJson(store), store)
    expect('store' in again && again.store.items.map((i) => i.name)).toEqual(['QA', 'QA (imported)'])
  })

  test('the built-in default is never stored and the URL pattern picks a preset', () => {
    const store = parseStore({ v: 1, defaultId: 'default', items: [{ ...preset, id: 'default' }, preset] })
    expect(store.items.map((i) => i.id)).toEqual(['t1'])
    expect(templateForUrl(store, 'http://127.0.0.1:8731/checkout').id).toBe('t1')
    expect(templateForUrl(store, 'http://example.com/').id).toBe('default')
  })
})

test.describe('banner patterns', () => {
  test('host, host+path and full-url globs', () => {
    const url = 'https://staging.shop.com/admin/users?id=1'
    expect(matchPattern('staging.shop.com', url)).toBe(true)
    expect(matchPattern('*.shop.com', url)).toBe(true)
    expect(matchPattern('shop.com', url)).toBe(false)
    expect(matchPattern('staging.shop.com/admin*', url)).toBe(true)
    expect(matchPattern('staging.shop.com/cart*', url)).toBe(false)
    expect(matchPattern('https://staging.shop.com/admin*', url)).toBe(true)
    expect(matchPattern('http://staging.shop.com/*', url)).toBe(false)
    expect(matchPattern('127.0.0.1:8731/*', 'http://127.0.0.1:8731/checkout')).toBe(true)
    expect(matchPattern('127.0.0.1:8731/*', 'chrome-extension://abc/page.html')).toBe(false)
    expect(matchPattern('', url)).toBe(false)
  })

  test('a pathological pattern stays fast and a regex-looking one is only text', () => {
    const start = Date.now()
    expect(matchPattern('*'.repeat(500) + 'x', 'http://a.com/' + 'a'.repeat(5000))).toBe(false) // over the length cap
    expect(matchPattern('*a*a*a*a*a*a*a*a*a*b', 'http://' + 'a'.repeat(2000) + '.com/')).toBe(false)
    expect(matchPattern('(a+)+$', 'http://aaaa.com/')).toBe(false)
    expect(Date.now() - start).toBeLessThan(500)
  })

  test('first enabled rule wins; disabled rules never match', () => {
    const rules = parseBanners([
      { id: '1', name: 'Off', color: '#ff0000', pattern: 'a.com', enabled: false },
      { id: '2', name: 'Staging', color: '#f59e0b', pattern: '*.com', enabled: true },
      { id: '3', name: 'Prod', color: '#dc2626', pattern: 'a.com', enabled: true },
    ])
    expect(matchBanner(rules, 'http://a.com/')?.name).toBe('Staging')
    expect(matchBanner(rules.slice(0, 1), 'http://a.com/')).toBeNull()
    expect(parseBanners([{ name: 'x', pattern: 'y', color: 'javascript:1' }])[0].color).toBe('#f59e0b')
  })
})

test.describe('settings sync guard', () => {
  test('a connection object or any secret-looking value is never synced', () => {
    expect(() => assertSyncSafe('peekaboo.connections', { github: { token: 'x' } })).toThrow(/never synced/)
    expect(() => assertSyncSafe('settings', { recordMode: 'max', token: 'ghp_x' })).toThrow(/token/)
    expect(() => assertSyncSafe('peekaboo.templates', { items: [{ password: 'p' }] })).toThrow(/token or password/)
    expect(() => assertSyncSafe('peekaboo.outbox', [])).toThrow(/never synced/)
    expect(assertSyncSafe('settings', normalizeSettings({}))).toContain('recordMode')
  })

  test('too much data is refused before anything is written', () => {
    expect(() => assertSyncSafe('peekaboo.templates', { body: 'x'.repeat(SYNC_TOTAL_LIMIT) })).toThrow(/Too much/)
  })

  test('chunks stay under the per-item limit and join back', () => {
    const value = { items: [{ body: 'é'.repeat(30_000) }] }
    const chunks = toChunks('k', JSON.stringify(value))
    for (const [name, piece] of Object.entries(chunks)) {
      if (typeof piece === 'string') expect(new TextEncoder().encode(JSON.stringify(piece)).length + name.length, name).toBeLessThan(8192)
    }
    expect(fromChunks('k', chunks)).toEqual(value)
    expect(fromChunks('k', {})).toBeUndefined()
  })
})

test('html escaping covers markup characters', () => {
  expect(escapeHtml('<img src=x onerror="a()">&\'')).toBe('&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;')
})
