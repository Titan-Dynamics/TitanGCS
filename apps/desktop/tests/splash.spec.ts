import { expect, go, test } from './app.ts'

/** The tests' windows open without it, unless their settings ask for it. */
test('the app starts without the splash screen where that is off', async ({ started: { page } }) => {
  await expect(page.locator('#splash')).toHaveCount(0)
})

test.describe('with a splash screen', () => {
  test.use({ settings: { show_splash: 'True' } })

  test('it covers the app as that starts, and goes by itself, or at once by a press', async ({ started: { page } }) => {
    const logo = page.locator('#splash .logo'), menu = page.getByRole('navigation', { name: 'Screens' })
    // the app is there under it, and still covered
    await expect(menu).toBeVisible()
    await expect(logo).toBeVisible()
    await expect(logo).toHaveCount(0, { timeout: 10_000 })
    expect(new URL(page.url()).hash).toBe('')
    await go(page, 'SETUP')
    // as main opens the main window
    await page.evaluate(() => { location.hash = 'splash' })
    await page.reload({ waitUntil: 'commit' })
    await expect(menu).toBeVisible()
    await page.mouse.click(400, 300)
    await expect(logo).toHaveCount(0, { timeout: 1500 })
  })
})
