/** What counts as a click and a double click on FLY's map: presses that stay where they are, not those that move the view. */
import type { Page } from '@playwright/test'
import { expect, framesPerSecond, SMOOTH, test } from './app.ts'

test.use({ query: 'fake=1' })

/** A press that moves by so many pixels, the nth that the system counts at that place. */
async function press(page: Page, x: number, y: number, n: number, by = 0): Promise<void> {
  await page.mouse.move(x, y)
  await page.mouse.down({ clickCount: n })
  if (by) await page.mouse.move(x + by, y + 10, { steps: 6 })
  await page.mouse.up({ clickCount: n })
}
for (const view of ['3D', 'Chase'])
  test(`${view}: two drags are no double click, and two clicks are`, async ({ started: { page } }) => {
    await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: view, exact: true }).click()
    await page.waitForTimeout(2000)
    const b = (await page.getByRole('application', { name: 'Map', exact: true }).boundingBox())!, x = b.x + b.width * 0.35, y = b.y + b.height * 0.7
    const asked = page.getByRole('dialog', { name: 'Enter Guided Mode Alt' })
    const goes = () => page.evaluate(() => (globalThis as unknown as { fakeSent: [string, { alt: number; frame: number }][] }).fakeSent.filter(([m]) => m === 'vehicle.guided').map(([, p]) => p))
    // each of the two moves it, or only one of them
    for (const [first, second] of [[80, 80], [80, 0], [0, 80]] as const) {
      await press(page, x, y, 1, first)
      await press(page, x, y, 2, second)
      await page.waitForTimeout(600)
      expect(await goes()).toEqual([])
      await page.keyboard.press('Escape')
      await page.waitForTimeout(900)
    }
    // Two presses are one double press only where the second is heard within a quarter of a second of the first (FlyMap.tsx
    // DOUBLE_MS): a window that is not shown draws a few frames a second on Windows, and hears them further apart
    const fps = await framesPerSecond(page)
    await press(page, x, y, 1)
    await press(page, x, y, 2)
    if (fps >= SMOOTH || view === 'Chase') {
      // the first asks how high, as the menu's Go here does, and nothing is sent before that is answered
      await expect(asked).toBeVisible()
      expect(await goes()).toEqual([])
      await asked.getByRole('textbox').fill('77')
      await page.keyboard.press('Enter')
      await expect.poll(async () => (await goes()).length).toBe(1)
      await expect(asked).toHaveCount(0)
      // the next goes at that height, and asks nothing
      await page.waitForTimeout(900)
      await press(page, x + 60, y, 1)
      await press(page, x + 60, y, 2)
      await expect.poll(async () => (await goes()).length).toBe(2)
      expect((await goes()).map(({ alt, frame }) => [alt, frame])).toEqual([[77, 3], [77, 3]])
      await expect(asked).toHaveCount(0)
    } else test.info().annotations.push({ type: 'not judged', description: `two clicks as a double click: the window draws ${fps} frames a second` })
  })

test.describe('a rover', () => {
  test.use({ query: 'fake=1&type=10' })
  test('is sent somewhere without being asked for an altitude', async ({ started: { page } }) => {
    const b = (await page.getByRole('application', { name: 'Map', exact: true }).boundingBox())!
    await press(page, b.x + b.width * 0.35, b.y + b.height * 0.6, 1)
    await page.getByRole('menuitem', { name: 'Go here' }).click()
    const sent = () => page.evaluate(() => (globalThis as unknown as { fakeSent: [string, { alt: number }][] }).fakeSent.filter(([m]) => m === 'vehicle.guided').map(([, p]) => p.alt))
    await expect.poll(sent).toEqual([0])
    await expect(page.getByRole('dialog', { name: 'Enter Guided Mode Alt' })).toHaveCount(0)
  })
})

test('Chase: a drag is no click, wherever the click after it lands', async ({ started: { page } }) => {
  await page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'Chase', exact: true }).click()
  await page.waitForTimeout(2000)
  // the click goes to the map's picture, as it does where the press was not captured
  await page.evaluate(() => { Element.prototype.setPointerCapture = () => undefined })
  const b = (await page.getByRole('application', { name: 'Map', exact: true }).boundingBox())!, x = b.x + b.width * 0.35, y = b.y + b.height * 0.7
  const menu = page.getByRole('menuitem', { name: 'Go here' })
  for (const by of [80, 30, 6]) {
    await press(page, x, y, 1, by)
    await page.waitForTimeout(700)
    await expect(menu).toHaveCount(0)
  }
  await press(page, x, y, 1)
  await expect(menu).toBeVisible()
})

test.describe('Click on vehicle to select', () => {
  test.use({ query: 'fake=3', settings: { ClickSwapMAV: 'True' } })
  test('over another vehicle the pointer is a hand and the ground’s mark is gone, and two clicks select it and send nothing', async ({ started: { page } }) => {
    const map = page.getByRole('application', { name: 'Map', exact: true }), b = (await map.boundingBox())!
    const on = () => map.locator('.maplibregl-canvas-container').evaluate((e) => [getComputedStyle(e).cursor, document.querySelector('.map [data-part="pointer-mark"]')!.hasAttribute('data-on')])
    const sent = (name: string) => page.evaluate((n) => (globalThis as unknown as { fakeSent: [string, { vehicle: string }][] }).fakeSent.filter(([m]) => m === n).map(([, p]) => p.vehicle), name)
    await page.waitForTimeout(2000)
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: 'Zoom out' }).click()
      await page.waitForTimeout(500)
    }
    const first = (await sent('vehicle.select')).at(-1)
    /** a place on the map's own picture where the pointer is that: the others are somewhere on it */
    const find = async (cursor: string) => {
      for (let y = b.y + 90; y < b.y + b.height - 40; y += 45)
        for (let x = b.x + 30; x < b.x + b.width - 60; x += 45) {
          await page.mouse.move(x, y)
          if ((await on())[0] === cursor && (await page.evaluate(([px, py]) => document.elementFromPoint(px!, py!) instanceof HTMLCanvasElement, [x, y]))) return { x, y }
        }
      throw new Error(`the pointer is nowhere: ${cursor}`)
    }
    // the bare ground
    await find('default')
    await expect.poll(on).toEqual(['default', true])
    const at = await find('pointer')
    await expect.poll(on).toEqual(['pointer', false])
    await press(page, at.x, at.y, 1)
    await press(page, at.x, at.y, 2)
    await expect.poll(async () => (await sent('vehicle.select')).at(-1)).not.toBe(first)
    await page.waitForTimeout(800)
    expect(await sent('vehicle.guided')).toEqual([])
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Enter Guided Mode Alt' })).toHaveCount(0)
  })
})
