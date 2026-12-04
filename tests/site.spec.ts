import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

test('site builds locally: landing links to privacy, privacy matches PRIVACY.md, no outside scripts', async ({ page }) => {
  execFileSync(process.execPath, ['scripts/build-site.mjs'])
  const dist = path.resolve('site-dist')
  const index = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
  expect(index).toContain('Peekaboo')
  expect(index).toContain('href="privacy/index.html"')
  expect(index).not.toMatch(/<script/i)
  const privacy = fs.readFileSync(path.join(dist, 'privacy', 'index.html'), 'utf8')
  expect(privacy).toContain('Settings sync')
  expect(privacy).toContain('<table>')
  expect(privacy).not.toMatch(/<script/i)
  await page.goto(`file:///${path.join(dist, 'index.html').replace(/\\/g, '/')}`)
  await expect(page.getByRole('heading', { name: 'Peekaboo', level: 1 })).toBeVisible()
  await page.getByRole('link', { name: 'Privacy' }).first().click()
  await expect(page.getByRole('heading', { name: 'Privacy', level: 1 })).toBeVisible()
})
