/** Chase and FPV are there once the vehicle knows where it is. In Chase a press on the map is the map's and a drag goes round the vehicle, and the map is in 2D again once it is disconnected. */
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { encodeV2 } from '@tgcs/core/mavlink/frame.ts'
import type { Page } from '@playwright/test'
import { addLink, expect, test } from './app.ts'

test.use({ query: '', settings: { Map_RightDrag: 'True' } })
const who = { sysid: 1, compid: 1 }
let craft: Server, timer: NodeJS.Timeout, placed = false
const sockets = new Set<Socket>()
const say = () => Buffer.concat([
  encodeV2('HEARTBEAT', { type: 1, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, who),
  encodeV2('ATTITUDE', { time_boot_ms: 1, roll: 0, pitch: 0, yaw: 0 }, who),
  // before its fix it says that it is at 0, 0, or drifts about there
  encodeV2('GLOBAL_POSITION_INT', { time_boot_ms: 1, ...(placed ? { lat: -277654000, lon: 1533301000 } : { lat: 420, lon: -310 }), alt: 612_000, relative_alt: 600_000, hdg: 0 }, who),
])
test.beforeAll(async () => {
  craft = createServer((s) => { sockets.add(s.on('error', () => undefined).on('data', () => undefined)) })
  timer = setInterval(() => sockets.forEach((s) => s.write(say())), 200)
  await new Promise<void>((done) => craft.listen(0, '127.0.0.1', done))
})
test.afterAll(() => {
  clearInterval(timer)
  sockets.forEach((s) => s.destroy())
  craft.close()
})

const mapOf = (page: Page) => page.getByRole('application', { name: 'Map', exact: true })
const view = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name, exact: true })
async function connect(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Connection', exact: true }).click()
  // the made-up vehicle answers nothing
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  await addLink(page, 'TCP', `127.0.0.1:${(craft.address() as AddressInfo).port}`)
  await expect(page.getByRole('button', { name: /^Connection: / })).toBeVisible()
  const panel = page.getByRole('complementary', { name: 'Connection' })
  if (await panel.isVisible()) await page.getByRole('button', { name: /^Connection: / }).click()
  await expect(panel).toBeHidden()
}

test('Chase and FPV are there once the vehicle knows where it is; in Chase a click opens the map’s menu and a drag none', async ({ started: { page } }) => {
  placed = false
  await connect(page)
  const map = mapOf(page)
  await expect(page.locator('.fly-where button.pill')).toContainText('No position')
  await page.waitForTimeout(1000)
  for (const name of ['Chase', 'FPV']) await expect(view(page, name)).toHaveCount(0)
  // the camera is driven: the browser has no touch of its own on the picture (fly/map/Director.tsx drive)
  const driven = () => map.locator('.maplibregl-canvas-container').evaluate((e) => e.style.touchAction === 'none')
  expect(await driven()).toBe(false)
  placed = true
  await expect(view(page, 'FPV')).toBeVisible()
  await view(page, 'Chase').click()
  await expect.poll(driven, { timeout: 10_000 }).toBe(true)
  await page.waitForTimeout(2500)

  const b = (await map.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height * 0.75, menu = page.getByRole('menu')
  await page.mouse.click(x, y)
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await page.waitForTimeout(400)
  for (const button of ['left', 'right'] as const) {
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.move(x + 150, y, { steps: 8 })
    await page.mouse.up({ button })
    await page.waitForTimeout(700)
    await expect(menu).toHaveCount(0)
  }
})

for (const from of ['Chase', 'FPV'])
  test(`${from}: once the vehicle is disconnected the map is in 2D, and its own`, async ({ started: { page } }) => {
    placed = true
    await connect(page)
    const driven = () => mapOf(page).locator('.maplibregl-canvas-container').evaluate((e) => e.style.touchAction === 'none')
    await view(page, from).click()
    await expect.poll(driven, { timeout: 10_000 }).toBe(true)
    await page.waitForTimeout(2500)
    await page.getByRole('button', { name: /^Connection: / }).click()
    await page.getByRole('button', { name: /^(Disconnect|Dismiss)$/ }).first().click()
    await expect(view(page, '2D')).toBeChecked()
    await expect(view(page, from)).toHaveCount(0)
    await expect.poll(driven, { timeout: 10_000 }).toBe(false)
  })
