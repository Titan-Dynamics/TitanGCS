/** The Android app's page, in what its web view has and with its native parts made up. docs/adr/0016-android.md */
import type { Page } from '@playwright/test'
import { expect, test } from './app.ts'

/** Runs before the page's own code: what apps/mobile/src/main.ts puts there, and none of what a web view has not. */
function webView(): void {
  const nothing = async () => undefined, saved: [string, string][] = []
  Object.assign(globalThis, { saved, tgcsNative: {
    list: async () => ({ ports: [], addresses: [] }), open: async () => { throw new Error('Nothing is plugged in.') }, onUsb() {}, keepRunning: nothing, keepScreenOn: nothing, colorBars: nothing,
    save: async (name: string, dataFor: (as: string) => Blob) => {
      saved.push([name, await dataFor(name).text()])
      return name
    },
  } })
  for (const name of ['serial', 'usb', 'bluetooth', 'wakeLock']) Reflect.deleteProperty(Navigator.prototype, name)
  for (const name of ['speechSynthesis', 'showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) Reflect.deleteProperty(window, name)
}
async function open(page: Page, url: string, query = ''): Promise<void> {
  await page.addInitScript(webView)
  await page.goto(`${url}?${query}quiet=1`)
  await page.getByRole('application', { name: 'Map', exact: true }).waitFor()
}
/** What Search everything has, which is every page, tool and setting that is offered. */
async function offers(page: Page, there: readonly string[], not: readonly string[]): Promise<void> {
  await page.getByRole('button', { name: 'Search everything' }).click()
  const words = page.getByRole('combobox', { name: 'Search everything' }), found = page.getByRole('option')
  for (const name of there) {
    await words.fill(name)
    await expect(found.filter({ hasText: name }).first(), name).toBeVisible()
  }
  for (const name of not) {
    await words.fill(name)
    await expect(found.filter({ hasText: name }), name).toHaveCount(0)
  }
  await page.keyboard.press('Escape')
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
  test('saves a file by Android’s own window, and opens one of any kind', async ({ app: { page, url } }) => {
    await open(page, url)
    await page.getByRole('button', { name: 'SETTINGS', exact: true }).click()
    await page.getByRole('button', { name: 'Open Folder' }).click()
    const files = page.getByRole('dialog', { name: 'Files', exact: true })
    await expect(files.getByRole('button', { name: 'Add a Folder' })).toHaveCount(0)
    await files.getByRole('button', { name: 'Download theme.schema.json' }).click()
    await expect.poll(() => page.evaluate(() => (globalThis as unknown as { saved: [string, string][] }).saved.map(([name, text]) => [name, text.includes('$schema')]))).toEqual([['theme.schema.json', true]])
    await files.getByRole('button', { name: 'Close' }).click()
    // with endings Android knows none of, its window closes the app
    await page.getByRole('button', { name: 'TOOLS' }).click()
    await page.getByRole('button', { name: 'Open: Review Log [Legacy]' }).click()
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Load A Log' }).click()])
    expect(await chooser.element().getAttribute('accept') ?? '').toBe('')
    await chooser.setFiles({ name: 'picked.param', mimeType: 'application/octet-stream', buffer: Buffer.from('NOT_A_LOG,1\n') })
    await expect(page.getByRole('dialog').filter({ hasText: 'picked.param' }).first()).toBeVisible()
  })
  test('has nothing that needs a folder of the tablet', async ({ app: { page, url } }) => {
    await open(page, url)
    await offers(page, ['Offline Maps', 'Log Index', 'Convert Logs'], ['Import Map Tiles', 'Sort TLogs', 'Geotag Photos', 'Plugin Manager', 'Security'])
    await page.getByRole('button', { name: 'PLAN', exact: true }).click()
    await page.getByRole('button', { name: 'Map', exact: true }).click()
    await expect(page.getByRole('menuitemcheckbox', { name: 'Grid' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Inject Custom Map' })).toHaveCount(0)
  })
  test('has no speech to set up, as its web view has none', async ({ app: { page, url } }) => {
    await open(page, url)
    await offers(page, ['Message severity', 'Vario'], ['Speech'])
    await page.getByRole('button', { name: 'SETTINGS', exact: true }).click()
    await expect(page.getByRole('combobox', { name: 'Severity' })).toBeVisible()
    await expect(page.getByText('Enable speech')).toHaveCount(0)
    await expect(page.getByRole('combobox', { name: 'Voice' })).toHaveCount(0)
    // the limits stay: the HUD warns at them too
    await page.goto(`${url}?fake=1&quiet=1`)
    await page.getByRole('button', { name: 'Show the screens' }).click()
    await page.getByRole('button', { name: 'SETUP', exact: true }).click()
    await page.getByRole('button', { name: 'Battery Monitor' }).click()
    await expect(page.getByLabel('Alert below this voltage').last()).toBeVisible()
    await expect(page.getByText('Low battery alert')).toHaveCount(0)
  })
  test('has nothing that needs a serial port but the vehicle’s link', async ({ app: { page, url } }) => {
    await open(page, url)
    await offers(page, ['MAVLink Signing', 'Sik Radio', 'GCS ID'], [
      'Install Firmware', 'RTK/GPS Inject', 'Bluetooth Setup', 'Antenna Tracker', 'AM32 Configurator', 'DFU Mode', 'MAVLink Mirror', 'NMEA', 'Cursor on Target', 'microdrones', 'Follow Me', 'Moving Base', 'Reboot board on serial connect',
    ])
    await page.locator('.top .chip.conn').click()
    await expect(page.getByRole('button', { name: 'Add a Serial Port' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Add link' }).click()
    await expect(page.getByRole('menuitem')).toHaveText([/^UDP/, /^TCP/, /^UDP/, /^WebSocket/])
  })
})
