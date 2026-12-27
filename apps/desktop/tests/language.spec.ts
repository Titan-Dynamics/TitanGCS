/** Another language: shown at once, and kept. */
import { expect, go, test } from './app.ts'

test.use({ query: 'fake=1' })
test('another language is shown at once, and kept', async ({ started: { page }, relaunch }) => {
  await go(page, 'SETTINGS')
  await page.getByRole('combobox', { name: 'Language' }).click()
  await expect(page.getByRole('option')).toHaveText(['English', 'Español', 'Français', 'Deutsch'])
  await page.getByRole('option', { name: 'Deutsch' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'de-DE')
  await expect(page.getByRole('combobox', { name: 'Sprache' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveCount(0)
  const again = (await relaunch()).page
  await expect(again.locator('html')).toHaveAttribute('lang', 'de-DE')
})
