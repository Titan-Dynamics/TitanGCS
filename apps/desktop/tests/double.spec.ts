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
      // it goes there at the height it flies at, and asks nothing
      await expect.poll(async () => (await goes()).length).toBe(1)
      const [to] = await goes()
      expect(to!.frame).toBe(3)
      expect(to!.alt).toBeGreaterThan(2)
      await expect(asked).toHaveCount(0)
    } else test.info().annotations.push({ type: 'not judged', description: `two clicks as a double click: the window draws ${fps} frames a second` })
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
