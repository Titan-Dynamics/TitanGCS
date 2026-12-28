/** FLY's camera with a vehicle high over the ground: what a press and a drag do in Chase, and a tilted map that is moved away from it and back. */
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { encodeV2 } from '@tgcs/core/mavlink/frame.ts'
import type { Page } from '@playwright/test'
import { addLink, expect, test } from './app.ts'

test.use({ query: '' })
const who = { sysid: 1, compid: 1 }
let craft: Server, timer: NodeJS.Timeout, placed = false
const sockets = new Set<Socket>()
const say = () => Buffer.concat([
  encodeV2('HEARTBEAT', { type: 1, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, who),
  encodeV2('ATTITUDE', { time_boot_ms: 1, roll: 0, pitch: 0, yaw: 0 }, who),
  ...(placed ? [encodeV2('GLOBAL_POSITION_INT', { time_boot_ms: 1, lat: -277654000, lon: 1533301000, alt: 312_000, relative_alt: 300_000, hdg: 0 }, who)] : []),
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
  await page.getByRole('button', { name: 'Connection Options…' }).click()
  await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  await addLink(page, 'TCP', `127.0.0.1:${(craft.address() as AddressInfo).port}`)
  await expect(view(page, 'Chase')).toBeEnabled()
  const panel = page.getByRole('complementary', { name: 'Connection' })
  if (await panel.isVisible()) await page.getByRole('button', { name: /^Connection: / }).click()
  await expect(panel).toBeHidden()
}

test('Chase, chosen before the vehicle says where it is: a click opens the map’s menu and a drag none', async ({ started: { page } }) => {
  placed = false
  await connect(page)
  const map = mapOf(page)
  await view(page, 'Chase').click()
  await page.waitForTimeout(500)
  // the camera is driven: the browser has no touch of its own on the picture (fly/map/Director.tsx drive)
  const driven = () => map.locator('.maplibregl-canvas-container').evaluate((e) => e.style.touchAction === 'none')
  expect(await driven()).toBe(false)
  placed = true
  await expect.poll(driven, { timeout: 10_000 }).toBe(true)
  await page.waitForTimeout(2500)

  const b = (await map.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height * 0.75, menu = page.getByRole('menu')
  await page.mouse.click(x, y)
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await page.waitForTimeout(400)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 150, y, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(700)
  await expect(menu).toHaveCount(0)
})

test('3D: moved away from the vehicle and back to where it is seen in the middle, the map goes with it again', async ({ started: { page } }) => {
  placed = true
  await connect(page)
  const map = mapOf(page), center = page.getByRole('button', { name: 'Re-center', exact: true })
  const goes = () => center.evaluate((e) => e.classList.contains('centered') || e.getAttribute('aria-pressed') === 'true')
  await view(page, '3D').click()
  await page.waitForTimeout(2500)
  expect(await goes()).toBe(true)
  const b = (await map.boundingBox())!, y = b.y + b.height * 0.6
  /** held still before it is let go: the map does not glide on */
  const drag = async (from: number, to: number) => {
    await page.mouse.move(from, y)
    await page.mouse.down()
    await page.mouse.move(to, y, { steps: 12 })
    await page.waitForTimeout(400)
    await page.mouse.up()
    await page.waitForTimeout(1000)
  }
  const mid = b.x + b.width / 2
  await drag(mid - 150, mid + 150)
  expect(await goes()).toBe(false)
  await drag(mid + 125, mid - 125)
  expect(await goes()).toBe(true)
})
