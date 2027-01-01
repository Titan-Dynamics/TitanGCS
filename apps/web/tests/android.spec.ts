/** The Android app's page, in what its web view has and with its native parts made up. docs/adr/0016-android.md */
import type { Page } from '@playwright/test'
import { expect, test } from './app.ts'

/** Runs before the page's own code: what apps/mobile/src/main.ts puts there, and none of what a web view has not. */
function webView(): void {
  const nothing = async () => undefined
  Object.assign(globalThis, { tgcsNative: {
    list: async () => ({ ports: [], addresses: [] }), open: async () => { throw new Error('Nothing is plugged in.') }, onUsb() {}, keepRunning: nothing, keepScreenOn: nothing, colorBars: nothing,
  } })
  for (const name of ['serial', 'usb', 'bluetooth', 'wakeLock']) Reflect.deleteProperty(Navigator.prototype, name)
  for (const name of ['speechSynthesis', 'showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) Reflect.deleteProperty(window, name)
}
async function open(page: Page, url: string, query = ''): Promise<void> {
  await page.addInitScript(webView)
  await page.goto(`${url}?${query}quiet=1`)
  await page.getByRole('application', { name: 'Map', exact: true }).waitFor()
}

test.describe('the Android app on a tablet', () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true })
  test('opens nothing in a window of its own, which would take the app’s place', async ({ app: { page, url } }) => {
    await open(page, url, 'fake=1&')
    await page.getByRole('tab', { name: 'Status' }).click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: 'Move Left' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Pop Out' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.getByRole('img', { name: /^Head-up display/ }).dblclick()
    await page.getByRole('button', { name: 'EKF Status' }).first().click()
    const ekf = page.getByRole('dialog', { name: 'EKF Status' })
    await expect(ekf.getByRole('button', { name: 'Close' })).toBeVisible()
    await expect(ekf.getByRole('button', { name: 'Pop Out' })).toHaveCount(0)
    expect(page.context().pages()).toHaveLength(1)
  })
})
