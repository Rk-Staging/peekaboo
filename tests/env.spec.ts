import { test, expect } from '@playwright/test'
import { capKeys, cookieNames } from '../src/lib/env-extra'
import { environmentDetails } from '../src/shared/format'
import type { EnvironmentInfo } from '../src/shared/types'

test('cookie names keep the name and drop the value', () => {
  expect(cookieNames('b=2; a=secret-value; ; c')).toEqual(['a', 'b', 'c'])
  expect(cookieNames('')).toEqual([])
})

test('key lists are sorted, unique and capped', () => {
  const many = Array.from({ length: 150 }, (_, i) => `key${String(i).padStart(3, '0')}`)
  expect(capKeys(many)).toHaveLength(100)
  expect(capKeys(['b', 'a', 'b'])).toEqual(['a', 'b'])
  expect(capKeys(['x'.repeat(200)])[0]).toHaveLength(80)
})

test('environment details say when storage is unavailable', () => {
  const base = { zoom: 1, locale: 'en-US', colorScheme: 'light' } as EnvironmentInfo
  expect(environmentDetails({ ...base, storageKeysUnavailable: true }).map((r) => r.value)).toContain('Storage keys unavailable')
  expect(environmentDetails({ ...base, localStorageKeys: ['a'] }).find((r) => r.label === 'localStorage keys')?.value).toContain('a')
  expect(environmentDetails(null)).toEqual([])
})

test('command names route to quick actions', async () => {
  const { commandAction } = await import('../src/lib/commands')
  expect(commandAction('peekaboo-screenshot')).toBe('screenshot')
  expect(commandAction('peekaboo-fullpage')).toBe('fullpage')
  expect(commandAction('peekaboo-record')).toBe('record')
  expect(commandAction('_execute_action')).toBeNull()
  expect(commandAction('other')).toBeNull()
})
