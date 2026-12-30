import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results/run',
  // each test starts an app of its own; one at a time, for the screen's sake
  workers: 1,
  timeout: 30_000,
  // CI's computer stands still for half a minute at times (tests/app.ts)
  expect: { timeout: process.env['CI'] ? 40_000 : 5000 },
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
})
