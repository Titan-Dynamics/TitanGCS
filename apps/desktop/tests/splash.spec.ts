import type { Page } from '@playwright/test'
import { expect, go, test } from './app.ts'

/** The tests' windows open without it: the page as main opens the main window. */
const again = async (page: Page) => {
  await page.evaluate(() => { location.hash = 'splash' })
  await page.reload({ waitUntil: 'commit' })
}

test('the splash screen covers the app as it starts, and goes by itself, or at once by a press', async ({ started: { page } }) => {
  const picture = page.locator('#splash .logo'), menu = page.getByRole('navigation', { name: 'Screens' })
  await expect(picture).toHaveCount(0)
  await again(page)
  await expect(picture).toBeVisible()
  // the app is there under it, and still covered
  await expect(menu).toBeVisible()
  await expect(picture).toBeVisible()
  await expect(picture).toHaveCount(0, { timeout: 10_000 })
  expect(new URL(page.url()).hash).toBe('')
  await go(page, 'SETUP')
  await again(page)
  await expect(menu).toBeVisible()
  await page.mouse.click(400, 300)
  await expect(picture).toHaveCount(0, { timeout: 1500 })
})
