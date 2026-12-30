/** The FLY screen's layout and its editor: the panels docked elsewhere, floating, taken away and put back, and all of it kept. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, shot, SMOKE, test } from './app.ts'

test.use({ query: 'fake=1', settings: { maplast_lat: '-27.7654', maplast_lng: '153.3301', maplast_zoom: '16' } })
test.setTimeout(120_000)

const panel = (page: Page, id: string) => page.locator(`.fly-panel[data-panel="${id}"]`)
const box = async (page: Page, id: string) => (await panel(page, id).boundingBox())!
const cover = (page: Page, id: string) => page.locator(`[data-edit="${id}"]`)
const layout = (page: Page, name: string) => page.getByRole('group', { name: 'Layouts' }).getByRole('button', { name, exact: true })
const kept = async (userData: string) => (JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>)['FlightData_Layout'] ?? ''
const settled = (page: Page) => page.waitForTimeout(700)
const start = async (page: Page) => {
  await page.getByRole('button', { name: 'Edit layout' }).click()
  await expect(page.getByRole('region', { name: 'Layout editor' })).toBeVisible()
  await settled(page)
}
const done = async (page: Page) => {
  await page.getByRole('region', { name: 'Layout editor' }).getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('region', { name: 'Layout editor' })).toHaveCount(0)
  await settled(page)
}
const drag = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, name?: string) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  if (name) await shot(page, name)
  await page.mouse.up()
  await settled(page)
}
const middle = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
/** a mark on the map's own canvas, which is gone if the map was made anew */
const mark = (page: Page) => page.locator('.maplibregl-canvas').first().evaluate((c) => { (c as HTMLElement).dataset['same'] = 'yes' })
const same = (page: Page) => expect(page.locator('.maplibregl-canvas').first()).toHaveAttribute('data-same', 'yes')

test('the HUD’s column goes to the right as a whole, and the layout is kept', SMOKE, async ({ started: { page, userData }, relaunch }) => {
  await expect(panel(page, 'hud').locator('canvas').first()).toBeVisible()
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
  await mark(page)
  const hud = await box(page, 'hud')
  await start(page)
  await shot(page, 'layout-editor')
  // what is under the covers takes no press
  await expect(panel(page, 'tabs:hud')).toHaveAttribute('inert', '')
  await page.getByRole('button', { name: 'Swap left and right' }).click()
  await settled(page)
  await done(page)
  const after = await box(page, 'hud'), map = await box(page, 'map')
  expect(after.x).toBeGreaterThan(map.x + 300)
  expect(after.width).toBeCloseTo(hud.width, -1)
  await same(page)
  await shot(page, 'layout-mirrored')
  await expect.poll(() => kept(userData)).toContain('"map"')
  const { page: again } = await relaunch()
  await expect.poll(async () => (await box(again, 'hud')).x).toBeGreaterThan(300)
})

test('the layouts there are, each with the same map all the while', async ({ started: { page } }) => {
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
  await mark(page)
  await start(page)
  for (const name of ['Map left', 'Full map', 'Widgets', 'Full HUD', 'Three columns', 'Classic']) {
    await layout(page, name).click()
    await expect(layout(page, name)).toHaveAttribute('aria-pressed', 'true')
    await settled(page)
    if (name === 'Widgets') await shot(page, 'layout-editor-widgets')
    await done(page)
    await shot(page, `layout-${name.toLowerCase().replaceAll(' ', '-')}`)
    await same(page)
    await start(page)
  }
})

test('a panel is dragged beside another, floats, changes its size, goes and comes back', async ({ started: { page } }) => {
  await start(page)
  // the HUD over the map: it floats there
  let map = middle(await box(page, 'map'))
  await drag(page, middle(await box(page, 'hud')), { x: map.x + 110, y: map.y + 90 }, 'layout-drag-float')
  await expect(panel(page, 'hud')).toHaveClass(/floating/)
  // moved as it is, and larger by a corner
  const was = await box(page, 'hud')
  await drag(page, { x: was.x + was.width / 2, y: was.y + was.height - 30 }, { x: was.x + was.width / 2 - 60, y: was.y + was.height - 70 })
  const moved = await box(page, 'hud')
  expect(moved.x).toBeLessThan(was.x - 40)
  await drag(page, { x: moved.x + moved.width + 1, y: moved.y + moved.height + 1 }, { x: moved.x + moved.width + 60, y: moved.y + moved.height + 50 })
  expect((await box(page, 'hud')).width).toBeGreaterThan(moved.width + 30)
  // Escape leaves it where it was
  const held = await box(page, 'hud')
  await page.mouse.move(held.x + 60, held.y + held.height - 30)
  await page.mouse.down()
  await page.mouse.move(held.x - 80, held.y + held.height - 130, { steps: 4 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await settled(page)
  expect((await box(page, 'hud')).x).toBeCloseTo(held.x, 0)
  // the tabs to the right of the map
  map = middle(await box(page, 'map'))
  const right = await box(page, 'map')
  await drag(page, middle(await box(page, 'tabs:hud')), { x: right.x + right.width - 40, y: map.y }, 'layout-drag-dock')
  expect((await box(page, 'tabs:hud')).x).toBeGreaterThan((await box(page, 'map')).x)
  // away with it, and back by Undo; away again by its minus, and back from the tray
  const tabs = await box(page, 'tabs:hud')
  await drag(page, { x: tabs.x + tabs.width / 2, y: tabs.y + 60 }, middle((await page.getByRole('region', { name: 'Layout editor' }).boundingBox())!), 'layout-drag-away')
  await expect(panel(page, 'tabs:hud')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(panel(page, 'tabs:hud')).toHaveCount(1)
  await cover(page, 'hud').getByRole('button', { name: 'Remove HUD and video' }).click()
  await expect(panel(page, 'hud')).toHaveCount(0)
  await page.getByRole('group', { name: 'Panels to add' }).getByRole('button', { name: 'HUD and video' }).click()
  await expect(panel(page, 'hud')).toHaveClass(/floating/)
  // by its keys, which are not the vehicle's or the camera's while the layout is edited
  const sent = () => page.evaluate(() => (globalThis as unknown as { fakeSent: unknown[] }).fakeSent.length), before = await sent()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(panel(page, 'hud')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+y')
  await expect(panel(page, 'hud')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(panel(page, 'hud')).toHaveCount(1)
  // with nothing left to redo it is still the layout's key
  await page.keyboard.press('ControlOrMeta+y')
  await page.waitForTimeout(300)
  expect(await sent()).toBe(before)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('region', { name: 'Layout editor' })).toHaveCount(0)
})

test('a single value and a tab of its own, and a layout with a name', async ({ started: { page } }) => {
  await start(page)
  await layout(page, 'Full map').click()
  await settled(page)
  const map = await box(page, 'map'), add = page.getByRole('group', { name: 'Panels to add' })
  await drag(page, middle((await add.getByRole('button', { name: 'Single value' }).boundingBox())!), { x: map.x + map.width * 0.7, y: map.y + map.height * 0.4 })
  const edit = page.getByRole('dialog', { name: 'Dashboard Tile' })
  await edit.getByRole('textbox', { name: 'Label' }).fill('Height')
  await edit.getByRole('button', { name: 'Done' }).click()
  await expect(panel(page, 'tile:1').getByRole('group', { name: /^Height/ })).toBeVisible()
  // Cancel takes one that is new away again
  await add.getByRole('button', { name: 'Single value' }).click()
  await edit.getByRole('button', { name: 'Cancel' }).click()
  await expect(panel(page, 'tile:2')).toHaveCount(0)
  // a tab that is a panel is in no strip
  await add.getByRole('button', { name: 'Messages' }).click()
  await expect(panel(page, 'tab:tabPagemessages')).toBeVisible()
  await page.getByRole('button', { name: 'Save layout' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Mine')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(layout(page, 'Mine')).toHaveAttribute('aria-pressed', 'true')
  await shot(page, 'layout-named')
  await done(page)
  await shot(page, 'layout-values')
  const strip = page.getByRole('tablist', { name: 'Under the map' })
  await expect(strip.getByRole('tab', { name: 'Actions' })).toBeVisible()
  await expect(strip.getByRole('tab', { name: 'Messages' })).toHaveCount(0)
  // the strip opens over the map's foot, and closes
  const high = (await box(page, 'map')).height
  await strip.getByRole('tab', { name: 'Actions' }).click()
  await settled(page)
  expect((await box(page, 'map')).height).toBeLessThan(high - 150)
  await strip.getByRole('tab', { name: 'Actions' }).click()
  await settled(page)
  expect((await box(page, 'map')).height).toBeCloseTo(high, 0)
  // and to another layout from the button's own menu
  await page.getByRole('button', { name: 'Edit layout' }).click({ button: 'right' })
  await page.getByRole('menuitemcheckbox', { name: 'Classic' }).click()
  await expect(strip.getByRole('tab', { name: 'Messages' })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Vehicle' })).toBeVisible()
})
