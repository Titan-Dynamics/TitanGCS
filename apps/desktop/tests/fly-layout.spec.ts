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
  for (const name of ['Switched', 'Cockpit', 'Full map', 'Widgets', 'Full HUD', 'Three columns', 'Classic']) {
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
  // away with it, and back by Undo; away again by its X, and back from the tray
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
  // with the HUD's tabs away, the strip under the map has them all
  await cover(page, 'tabs:hud').getByRole('button', { name: 'Remove Tabs' }).click()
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

test('the dashboard in eight columns and one row, along the bottom', async ({ started: { page, userData }, relaunch }) => {
  const tiles = page.locator('.dash>.tile'), grid = page.getByRole('dialog', { name: 'Columns and Rows' }), size = (name: string) => grid.getByRole('button', { name, exact: true })
  await expect(tiles).toHaveCount(15)
  // from its own menu
  await tiles.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Columns and Rows' }).click()
  await size('8 × 1').hover()
  await expect(grid).toContainText('Not shown: 7')
  await shot(page, 'grid-picker')
  await size('8 × 1').click()
  await expect(grid).toHaveCount(0)
  await expect(tiles).toHaveCount(8)
  // dragged from the tray to the bottom it is as low as one row is
  await start(page)
  const map = await box(page, 'map'), foot = await box(page, 'tabs:hud')
  await drag(page, middle((await page.getByRole('group', { name: 'Panels to add' }).getByRole('button', { name: 'Dashboard' }).boundingBox())!), { x: map.x, y: foot.y + foot.height - 3 }, 'grid-dock')
  const low = await box(page, 'tab:tabQuick')
  expect(low.width).toBeGreaterThan(low.height * 10)
  await shot(page, 'grid-docked')
  // two rows by the panel's own button: higher, with a place left for one more tile
  const knob = cover(page, 'tab:tabQuick').getByRole('button', { name: 'Columns and Rows' })
  await cover(page, 'tab:tabQuick').hover()
  await knob.click()
  // Escape closes that alone
  await page.keyboard.press('Escape')
  await expect(grid).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Layout editor' })).toBeVisible()
  await cover(page, 'tab:tabQuick').hover()
  await knob.click()
  await size('8 × 2').click()
  await settled(page)
  expect((await box(page, 'tab:tabQuick')).height).toBeGreaterThan(low.height * 1.6)
  await done(page)
  await expect(tiles).toHaveCount(15)
  await shot(page, 'grid-two-rows')
  await page.locator('.dash').getByRole('button', { name: 'Add Tile' }).click()
  await page.getByRole('dialog', { name: 'Add Tile' }).getByRole('option').first().click()
  await expect(tiles).toHaveCount(16)
  await expect.poll(() => kept(userData)).toContain('"rows":2')
  const { page: again } = await relaunch()
  await expect(again.locator('.dash>.tile')).toHaveCount(16)
  // by its room again, with all of them
  await again.locator('.dash>.tile').first().click({ button: 'right' })
  await again.getByRole('menuitem', { name: 'Columns and Rows' }).click()
  await again.getByRole('dialog', { name: 'Columns and Rows' }).getByRole('button', { name: 'Automatic' }).click()
  await expect.poll(() => kept(userData)).not.toContain('"grid"')
})

test('a window and the Connection panel lie over the panels that float', async ({ started: { page } }) => {
  await start(page)
  await layout(page, 'Widgets').click()
  await settled(page)
  await done(page)
  /** what is seen in the middle of where the two are both */
  const over = async (panels: string, what: string) => page.evaluate(([p, w]) => {
    const top = document.querySelector(w!)!, b = top.getBoundingClientRect()
    return [...document.querySelectorAll(p!)].flatMap((el) => {
      const a = el.getBoundingClientRect(), x = [Math.max(a.left, b.left), Math.min(a.right, b.right)] as const, y = [Math.max(a.top, b.top), Math.min(a.bottom, b.bottom)] as const
      return x[1] - x[0] > 4 && y[1] - y[0] > 4 ? [top.contains(document.elementFromPoint((x[0] + x[1]) / 2, (y[0] + y[1]) / 2))] : []
    })
  }, [panels, what])
  await page.keyboard.press('ControlOrMeta+f')
  await expect(page.getByRole('dialog', { name: 'Tools' })).toBeVisible()
  await settled(page)
  await shot(page, 'layout-window-over')
  const seen = await over('.fly-panel.floating', '[data-window] [role="dialog"], [data-window] dialog')
  expect(seen.length).toBeGreaterThan(1)
  expect(seen).not.toContain(false)
  await page.getByRole('dialog', { name: 'Tools' }).getByRole('button', { name: 'Close' }).click()
  // the map floats at the right there, where the Connection panel opens
  await start(page)
  await layout(page, 'Full HUD').click()
  await settled(page)
  await done(page)
  await page.locator('.top .chip.conn').click()
  await expect(page.getByRole('complementary', { name: 'Connection' })).toBeVisible()
  await settled(page)
  await shot(page, 'layout-connection-over')
  expect(await over('.fly-panel.floating', 'aside[aria-label="Connection"], [role="complementary"][aria-label="Connection"]')).toEqual([true])
})

test.describe('a layout without tabs', () => {
  test.use({ settings: { FlightData_Layout: JSON.stringify({ dock: { panel: 'map' }, floats: [], tiles: {} }) } })
  test('a tab from Search opens in a window of the page, once', async ({ started: { app, page } }) => {
    const find = async (name: string) => {
      await page.keyboard.press('ControlOrMeta+k')
      await page.getByRole('combobox', { name: 'Search everything' }).fill(name)
      await page.getByRole('option', { name: new RegExp(`^${name}.*FLY tab`) }).first().click()
    }
    await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
    const windows = app.windows().length, status = page.getByRole('dialog', { name: 'Status', exact: true })
    await find('Status')
    await expect(status).toBeVisible()
    await expect(status.getByLabel('Search the status values')).toBeVisible()
    await shot(page, 'layout-tab-window')
    await find('Status')
    await find('Messages')
    const messages = page.getByRole('dialog', { name: 'Messages', exact: true })
    await expect(messages).toBeVisible()
    await expect(status).toHaveCount(1)
    expect(app.windows()).toHaveLength(windows)
    // the newest is over the one before it
    for (const one of [messages, status]) {
      await one.getByRole('button', { name: 'Close' }).click()
      await expect(one).toHaveCount(0)
    }
  })
})

test.describe('the video over the map', () => {
  // the map with its tabs, and the video as Widgets has it
  const over = { dock: { dir: 'down', a: { panel: 'map' }, b: { panel: 'tabs:map' } }, floats: [{ panel: 'hud', ax: -1, ay: -1, x: 12, y: 104, w: 376, h: 282, fit: true }], tiles: {} }
  test.use({ query: 'fake=1&traffic=around', settings: { enableadsb: 'True', FlightData_Layout: JSON.stringify(over) } })
  const wait = (page: Page) => page.waitForTimeout(500)
  test('is as wide as the map’s controls, is dragged and made larger without the editor, and the map’s own parts go out of its way', async ({ started: { page, userData } }) => {
    await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
    await settled(page)
    await mark(page)
    const part = async (of: string) => (await page.locator(of).boundingBox())!
    const line = await part('.fly-view'), first = await box(page, 'hud')
    expect(first.x).toBeCloseTo(line.x, 0)
    expect(first.width).toBeCloseTo(line.width, -1)
    // also as the line grows, by the HUD's tick in the view from the vehicle
    const view = (name: string) => page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name, exact: true }), apart = async () => Math.abs((await box(page, 'hud')).width - (await part('.fly-view')).width)
    expect(await apart()).toBeLessThan(2)
    await view('FPV').click()
    await expect.poll(async () => (await part('.fly-view')).width).toBeGreaterThan(line.width + 30)
    await expect.poll(apart).toBeLessThan(2)
    await view('2D').click()
    await expect.poll(async () => (await box(page, 'hud')).width).toBeCloseTo(first.width, -1)
    await settled(page)

    const where = await part('.fly-where'), map = await box(page, 'map')
    // over the wind and the position: they go over it
    await drag(page, middle(first), { x: map.x + first.width / 2 + 10, y: map.y + map.height - first.height / 2 - 5 })
    const low = await box(page, 'hud')
    expect(low.y + low.height).toBeGreaterThan(where.y)
    await expect.poll(async () => { const w = await part('.fly-where'); return w.y + w.height }).toBeLessThanOrEqual(low.y - 7)
    await shot(page, 'layout-video-left')
    // and back where they were once it is gone from there; a drag opened no window of the HUD's, nor the HUD in one of its own
    await drag(page, middle(low), middle(map))
    await expect.poll(async () => Math.round((await part('.fly-where')).y)).toBe(Math.round(where.y))
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // larger by a corner, in its shape
    const mid = await box(page, 'hud')
    await drag(page, { x: mid.x + mid.width - 1, y: mid.y + mid.height - 1 }, { x: mid.x + mid.width + 90, y: mid.y + mid.height + 60 })
    const large = await box(page, 'hud')
    expect(large.width).toBeGreaterThan(mid.width + 60)
    expect(large.width / large.height).toBeCloseTo(mid.width / mid.height, 1)
    expect(Math.round(large.x)).toBe(Math.round(mid.x))
    await expect.poll(() => kept(userData)).not.toContain('"fit"')

    // the radar: over the video from the foot, and under it from the top
    const radar = page.getByRole('group', { name: 'ADS-B radar' })
    await expect(radar).toBeVisible()
    await drag(page, middle(large), { x: map.x + map.width - large.width / 2 - 14, y: map.y + map.height - large.height / 2 - 60 })
    await wait(page)
    const right = await box(page, 'hud'), round = (await radar.boundingBox())!
    expect(round.y + round.height).toBeLessThanOrEqual(right.y - 7)
    await shot(page, 'layout-video-right')
    // put at the top by the person it stays there, and goes under the video that comes to it
    await drag(page, middle({ ...round }), { x: middle(round).x, y: map.y + 80 })
    await wait(page)
    expect((await radar.boundingBox())!.y).toBeLessThan(map.y + 70)
    await drag(page, middle(right), { x: middle(right).x, y: map.y + right.height / 2 + 70 })
    await wait(page)
    const high = await box(page, 'hud')
    expect((await radar.boundingBox())!.y).toBeGreaterThanOrEqual(high.y + high.height + 7)
    await shot(page, 'layout-video-top')
    await same(page)
  })
})

test.describe('the dashboard over the foot of the map', () => {
  const over = { dock: { dir: 'down', a: { panel: 'map' }, b: { panel: 'tabs:map' } }, floats: [{ panel: 'tab:tabQuick', ax: 0, ay: 1, x: 0, y: 54, w: 620, h: 220 }], tiles: {} }
  test.use({ settings: { FlightData_Layout: JSON.stringify(over) } })
  test('the tabs that open at the foot of the map lie under nothing that floats there', async ({ started: { page } }) => {
    await page.getByRole('tablist', { name: 'Under the map' }).getByRole('tab', { name: 'Messages' }).click()
    await settled(page)
    await shot(page, 'layout-over-tabs')
    const tabs = await box(page, 'tabs:map'), dash = await box(page, 'tab:tabQuick')
    expect(dash.y + dash.height).toBeLessThanOrEqual(tabs.y)
    // edited, they are closed: what floats is where it is without them
    await start(page)
    expect((await box(page, 'tabs:map')).height).toBeLessThan(40)
    await done(page)
    await expect.poll(async () => (await box(page, 'tabs:map')).height).toBeGreaterThan(200)
  })
})

test('the values of Widgets are changed where they are, and the dashboard’s columns and rows come back after other layouts', async ({ started: { page } }) => {
  const tiles = page.locator('.dash>.tile'), grid = page.getByRole('dialog', { name: 'Columns and Rows' }), edits = page.getByRole('dialog', { name: 'Dashboard Tile' })
  const change = async (name: string) => {
    await page.getByRole('button', { name: 'Edit layout' }).click({ button: 'right' })
    await page.getByRole('menuitemcheckbox', { name, exact: true }).click()
    await settled(page)
  }
  await expect(tiles).toHaveCount(15)
  await tiles.first().click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Columns and Rows' }).click()
  await grid.getByRole('button', { name: '4 × 3', exact: true }).click()
  await expect(tiles).toHaveCount(12)
  await change('Cockpit')
  await expect(tiles).toHaveCount(8)
  await change('Widgets')
  await expect(tiles).toHaveCount(6)
  const speed = panel(page, 'tile:2').locator('.tile')
  // each by a double click, and by the right button
  await speed.dblclick()
  await edits.getByRole('textbox', { name: 'Label' }).fill('Fast')
  await edits.getByRole('button', { name: 'Done' }).click()
  await expect(speed).toHaveAccessibleName(/^Fast/)
  await speed.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(edits.getByRole('textbox', { name: 'Label' })).toHaveValue('Fast')
  await edits.getByRole('button', { name: 'Cancel' }).click()
  await panel(page, 'tile:3').locator('.tile').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await expect(tiles).toHaveCount(5)
  await change('Classic')
  await expect(tiles).toHaveCount(12)
})

test('a single value is edited and removed where it is, without editing the layout', async ({ started: { page } }) => {
  await start(page)
  await page.getByRole('group', { name: 'Panels to add' }).getByRole('button', { name: 'Single value' }).click()
  const edits = page.getByRole('dialog', { name: 'Dashboard Tile' }), one = panel(page, 'tile:1').locator('.tile')
  await edits.getByRole('button', { name: 'Done' }).click()
  await done(page)
  await one.dblclick()
  await edits.getByRole('textbox', { name: 'Label' }).fill('Mine')
  await edits.getByRole('button', { name: 'Done' }).click()
  await expect(one).toHaveAccessibleName(/^Mine/)
  await one.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await expect(panel(page, 'tile:1')).toHaveCount(0)
})
