import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  webServer: {
    command: 'node demo/server.mjs',
    url: 'http://127.0.0.1:8731/checkout',
    reuseExistingServer: true,
    timeout: 30_000,
  },
})
