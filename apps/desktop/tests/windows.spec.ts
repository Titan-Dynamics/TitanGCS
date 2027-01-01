/** The app's windows that are not modal: one asked for again comes back into view, wherever it was left. */
import { expect, shot, test } from './app.ts'
import type { Locator, Page } from '@playwright/test'

test.use({ query: 'fake=1' })

const inView = async (page: Page, w: Locator) => {
  const box = (await w.boundingBox())!
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(size.width)
  expect(box.y + Math.min(box.height, 120)).toBeLessThanOrEqual(size.height)
}

test('EKF Status, moved to a corner and the app made smaller, comes back into view when asked for again', async ({ started: { app, page } }) => {
  const button = page.getByRole('button', { name: 'EKF Status' })
  await button.click()
  const w = page.getByRole('dialog', { name: 'EKF Status' })
  await expect(w).toBeVisible()
  // to the bottom right, as far as it goes
  const title = (await w.locator('.wt h2').boundingBox())!
  await page.mouse.move(title.x + 10, title.y + 10)
  await page.mouse.down()
  await page.mouse.move(5000, 5000, { steps: 4 })
  await page.mouse.up()
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    const [width, height] = win.getSize()
    win.setSize(width! - 400, height! - 300)
  })
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(size.width)
  // still on the screen, its title within reach
  const now = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  // within a pixel or two: the window's place is kept to the pixel, its box is not. It is put right as the page hears of its new size
  await expect.poll(async () => (await w.locator('.wt').boundingBox())!.x + 80).toBeLessThanOrEqual(now.width + 2)
  await expect.poll(async () => (await w.locator('.wt').boundingBox())!.y + 40).toBeLessThanOrEqual(now.height + 2)
  // asked for again: the whole window in view
  await button.click()
  await inView(page, w)
  await expect(w).toBeFocused()
})

test('a window that is open but was closed underneath is shown again when asked for', async ({ started: { page } }) => {
  const button = page.getByRole('button', { name: 'EKF Status' })
  await button.click()
  const w = page.getByRole('dialog', { name: 'EKF Status' })
  await expect(w).toBeVisible()
  // closed by the browser without its close event reaching the app
  await w.evaluate((d: HTMLDialogElement) => {
    d.addEventListener('close', (e) => e.stopImmediatePropagation(), { capture: true, once: true })
    d.close()
  })
  await expect(w).toBeHidden()
  await button.click()
  await expect(w).toBeVisible()
  await inView(page, w)
})

/** A tool, by Search. */
const find = async (page: Page, name: string) => {
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('combobox', { name: 'Search everything' }).fill(name)
  await page.getByRole('option', { name: new RegExp(`^${name}`) }).first().click()
}
for (const [bar, settings] of [['there', { auto_hide_left_panel: 'False' }], ['hidden', { auto_hide_left_panel: 'True' }]] as const)
  test.describe(`with the left bar ${bar}`, () => {
    test.use({ settings: { ...settings, Interface_Minimized: JSON.stringify([{ id: 'tab:tabStatus', title: 'Status', icon: 'list' }]) } })
    test('a window is minimized to it, goes on as it was, and comes back', async ({ started: { page } }) => {
      const status = page.getByRole('dialog', { name: 'Status', exact: true }), ekf = page.getByRole('dialog', { name: 'EKF Status' })
      const windows = page.getByRole('group', { name: 'Minimized windows' }), logo = page.getByRole('button', { name: 'Show the screens' }), show = async () => { if (bar === 'hidden') await logo.hover() }
      await show()
      await windows.getByRole('button', { name: 'Status', exact: true }).click()
      await status.getByLabel('Search the status values').fill('airspeed')
      // once it has come in
      await status.evaluate((w) => Promise.all(w.getAnimations().map((a) => a.finished)))
      const was = (await status.boundingBox())!
      await status.getByRole('button', { name: 'Minimize' }).click()
      await expect(status).toBeHidden()
      // a bar that is hidden stays so
      await expect(windows).toBeVisible({ visible: bar === 'there' })
      await find(page, 'EKF Status')
      await ekf.getByRole('button', { name: 'Minimize' }).click()
      await expect(ekf).toBeHidden()
      await show()
      await expect(windows.getByRole('button', { name: /^(Status|EKF Status)$/ })).toHaveCount(2)
      await shot(page, `windows-minimized-${bar}`)
      await windows.getByRole('button', { name: 'Status', exact: true }).click()
      await expect(status).toBeVisible()
      // where it was, with what was typed
      await expect(status.getByLabel('Search the status values')).toHaveValue('airspeed')
      await expect.poll(async () => { const b = (await status.boundingBox())!; return [b.x, b.y, b.width].map(Math.round) }).toEqual([was.x, was.y, was.width].map(Math.round))
      // it stays on the bar, marked while it is seen, and pressed again it goes back
      const button = windows.getByRole('button', { name: 'Status', exact: true })
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await show()
      await shot(page, `windows-open-${bar}`)
      await button.click()
      await expect(status).toBeHidden()
      await expect(button).toHaveAttribute('aria-pressed', 'false')
      // one asked for again comes out of the bar, and one that is closed is no longer on it
      await find(page, 'EKF Status')
      await expect(ekf).toBeVisible()
      await show()
      await button.click()
      await status.getByRole('button', { name: 'Close' }).click()
      await expect(button).toHaveCount(0)
      await show()
      await windows.getByRole('button', { name: 'EKF Status', exact: true }).click({ button: 'right' })
      await shot(page, `windows-menu-${bar}`)
      await page.getByRole('menuitem', { name: 'Close window' }).click()
      await expect(windows).toHaveCount(0)
      await expect(ekf).toHaveCount(0)
    })
  })

test.describe('from when the app was closed', () => {
  const flight = { vehicle: '1:1:1', sysid: 1, kind: 'Copter', version: 'ArduCopter V4.6.0', several: false, start: 1_790_000_000_000, end: 1_790_000_600_000, reason: 'disarmed', worthShowing: true, summary: { armed_time_s: 600, distance_m: 900 }, modes: [], alerts: [], path: [] }
  const field = { vehicle: '1:1:1', sysid: 1, compid: 1, msgid: 30, message: 'ATTITUDE', field: 'roll' }
  const kept = [
    { id: 'tab:tabPagemessages', title: 'Messages', icon: 'warn' }, { id: 'graph:status alt', title: 'alt', icon: 'chart' }, { id: 'graph:1:1:1 30 roll', title: 'ATTITUDE.roll', icon: 'chart', data: field },
    { id: 'logbrowse 1', title: 'gone.bin', icon: 'file', data: 'C:/gone.bin' }, { id: `flight-summary 1:1:1 ${flight.start}`, title: 'Flight', icon: 'info', data: flight }, { id: 'a tool that is no more', title: 'Gone', icon: 'x' }, { id: 'tools', title: 'Tools', icon: 'tools' }, { id: 'nothere', title: 'Gone', icon: 'x' },
  ]
  test.use({ settings: { auto_hide_left_panel: 'False', Interface_Minimized: JSON.stringify(kept) } })
  test('a window of each kind opens again', async ({ started: { page } }) => {
    const windows = page.getByRole('group', { name: 'Minimized windows' })
    // one that is not among the tools now is left out, and Tools, which has its own button there
    await expect(windows.locator('[data-place]')).toHaveCount(6)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    for (const { id } of kept.slice(0, 5)) {
      await windows.locator(`[data-place="${id}"]`).click()
      await expect(page.locator(`[data-window="${id}"] dialog`)).toBeVisible()
      await expect(windows.locator(`[data-place="${id}"]`)).toHaveAttribute('aria-pressed', 'true')
    }
  })
})

test.describe('several of them', () => {
  test.use({ settings: { auto_hide_left_panel: 'False' } })
  test('the minimized windows are dragged into another order, and are there when the app is opened again', async ({ started: { page }, relaunch }) => {
    const names = (p: Page) => p.getByRole('group', { name: 'Minimized windows' }).getByRole('button')
    for (const name of ['EKF Status', 'Vibration', 'Prearm Checks']) {
      await find(page, name)
      await page.getByRole('dialog', { name }).getByRole('button', { name: 'Minimize' }).click()
      await expect(page.getByRole('dialog', { name })).toBeHidden()
    }
    await expect(names(page)).toHaveText(['EKF Status', 'Vibration', 'Prearm Checks'])
    // the first one under the last
    const from = (await names(page).first().boundingBox())!, to = (await names(page).last().boundingBox())!
    await page.mouse.move(from.x + 20, from.y + 18)
    await page.mouse.down()
    await page.mouse.move(to.x + 20, to.y + 24, { steps: 8 })
    await shot(page, 'windows-dragged')
    await page.mouse.up()
    await expect(names(page)).toHaveText(['Vibration', 'Prearm Checks', 'EKF Status'])
    // which is no press on it
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const { page: again } = await relaunch()
    await expect(names(again)).toHaveText(['Vibration', 'Prearm Checks', 'EKF Status'])
    await names(again).last().click()
    await expect(again.getByRole('dialog', { name: 'EKF Status' })).toBeVisible()
    await expect(names(again)).toHaveText(['Vibration', 'Prearm Checks', 'EKF Status'])
  })
})

test('Link Stats that is moved out stays on top of the others', async ({ started: { app, page } }) => {
  await page.keyboard.press('Control+f')
  await page.getByRole('button', { name: 'Open: Link Stats' }).click()
  const w = page.getByRole('dialog', { name: 'Link Stats' })
  const [own] = await Promise.all([app.waitForEvent('window'), w.getByRole('button', { name: 'Pop Out' }).click()])
  await expect(own).toHaveTitle('Link Stats')
  await expect(w).toHaveCount(0)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((b) => b.isAlwaysOnTop()).map((b) => b.getTitle()))).toEqual(['Link Stats'])
})

test.describe('with a window made ready', () => {
  test.use({ env: { TGCS_SPARE: '1' } })
  test('what is moved out is shown by the one that waits, and the next is made', async ({ started: { app, page } }) => {
    const own = await app.waitForEvent('window', { timeout: 20_000 })
    // it waits for what it is to show
    await expect.poll(() => own.evaluate(() => document.querySelector('#root')?.childElementCount ?? -1)).toBeGreaterThanOrEqual(0)
    await page.keyboard.press('Control+f')
    await page.getByRole('button', { name: 'Open: MAVLink Inspector' }).click()
    await page.getByRole('dialog', { name: 'MAVLink Inspector' }).getByRole('button', { name: 'Pop Out' }).click()
    await expect(own).toHaveTitle('MAVLink Inspector')
    await expect(own.locator('.popped')).toBeVisible()
    expect(new URL(own.url()).searchParams.get('view')).toBe('window:inspector')
    // loaded again it is still that
    await own.reload()
    await expect(own.locator('.popped')).toBeVisible()
    await expect.poll(() => app.windows().length, { timeout: 20_000 }).toBe(3)
  })
})
