import { test, expect } from '@playwright/test'
import { errorFor } from '../src/lib/integrations/client'
import { toAdf } from '../src/lib/integrations/jira'
import { NEEDS_USER, nextAttempt } from '../src/lib/integrations/outbox'
import { cleanBaseUrl, ensurePermission, originsFor } from '../src/lib/integrations/permissions'
import { IntegrationError } from '../src/lib/integrations/types'
import { connectionFromForm } from '../src/sidepanel/integrations-panel'

test('base URLs must be https and carry no credentials', () => {
  expect(cleanBaseUrl(' https://acme.atlassian.net/ ')).toBe('https://acme.atlassian.net')
  expect(cleanBaseUrl('https://dev.azure.com/acme/')).toBe('https://dev.azure.com/acme')
  expect(() => cleanBaseUrl('http://acme.atlassian.net')).toThrow(/https/)
  expect(() => cleanBaseUrl('https://user:pw@acme.atlassian.net')).toThrow(/password/)
  expect(() => cleanBaseUrl('acme')).toThrow(/https/)
})

test('origins: provider hosts plus a self-hosted origin', () => {
  expect(originsFor('github')).toEqual(['https://api.github.com/*', 'https://uploads.github.com/*'])
  expect(originsFor('jira', 'https://jira.example.org/base')).toContain('https://jira.example.org/*')
  expect(originsFor('jira', 'https://acme.atlassian.net')).toContain('https://acme.atlassian.net/*')
})

test('permission wrapper: a refused or failing request is a clear error', async () => {
  const g = globalThis as unknown as { chrome?: unknown }
  g.chrome = { permissions: { request: async () => false } }
  await expect(ensurePermission('trello')).rejects.toThrow(/needs permission/)
  g.chrome = { permissions: { request: async () => Promise.reject(new Error('no gesture')) } }
  await expect(ensurePermission('trello')).rejects.toMatchObject({ kind: 'permission' })
  g.chrome = { permissions: { request: async () => true } }
  await expect(ensurePermission('trello')).resolves.toBeUndefined()
  delete g.chrome
})

test('HTTP errors map to human messages and only offline / 429 / 5xx are retryable', () => {
  expect(errorFor(401, 'GitHub').message).toMatch(/rejected the token/)
  expect(errorFor(401, 'GitHub').retryable).toBe(false)
  expect(errorFor(403, 'Jira').message).toMatch(/permission/)
  expect(errorFor(404, 'Jira').kind).toBe('notfound')
  expect(errorFor(429, 'Linear', 5000)).toMatchObject({ kind: 'retry', retryAfterMs: 5000 })
  expect(errorFor(503, 'Trello').retryable).toBe(true)
  expect(new IntegrationError('offline', 'x').retryable).toBe(true)
})

test('outbox back-off honours Retry-After and never schedules a 401', () => {
  const now = 1_000_000
  expect(nextAttempt(0, errorFor(401, 'GitHub'), now)).toBe(NEEDS_USER)
  expect(nextAttempt(0, new Error('boom'), now)).toBe(NEEDS_USER)
  expect(nextAttempt(0, errorFor(503, 'GitHub'), now)).toBe(now + 30_000)
  expect(nextAttempt(9, errorFor(503, 'GitHub'), now)).toBe(now + 1_800_000)
  expect(nextAttempt(0, errorFor(429, 'GitHub', 300_000), now)).toBe(now + 300_000)
})

test('connect form: needs a token, defaults the issue type, rejects http', () => {
  expect(() => connectionFromForm('github', { repo: 'a/b' })).toThrow(/token/)
  const jira = connectionFromForm('jira', { base: 'https://acme.atlassian.net', user: 'a@b.c', token: 't', project: 'APP' })
  expect(jira).toMatchObject({ baseUrl: 'https://acme.atlassian.net', user: 'a@b.c', destination: { project: 'APP', issueType: 'Bug' } })
  expect(() => connectionFromForm('azure', { base: 'http://dev.azure.com/x', token: 't' })).toThrow(/https/)
})

test('Jira description is Atlassian Document Format', () => {
  const doc = toAdf('# Title\n\nline one\n- item') as { type: string; content: { type: string }[] }
  expect(doc.type).toBe('doc')
  expect(doc.content.map((node) => node.type)).toEqual(['heading', 'paragraph', 'paragraph'])
})
