/** Quality in Map Settings: what Limited takes off the map, and that all of it is back with Full. packages/ui/src/map/quality.ts */
import type { Page } from '@playwright/test'
import { expect, go, test } from './app.ts'

test.use({ query: 'fake=1', settings: { Weather_Wind: 'True', Weather_Rain: 'True', Weather_TimeOfDay: 'Day', Weather_Clouds: 'Decorative' } })
const views = (page: Page) => page.getByRole('radiogroup', { name: 'View' })
const choose = async (page: Page, quality: string) => {
  const box = page.getByRole('dialog', { name: 'Map settings' })
  await box.getByRole('combobox', { name: 'Quality' }).click()
  await page.getByRole('option', { name: quality, exact: true }).click()
  await expect(box.getByRole('combobox', { name: 'Quality' })).toHaveText(quality)
  return box
}

test('Limited has no other view and of the weather the rain alone, and Full has again what was chosen', async ({ started: { page } }) => {
  await views(page).getByRole('radio', { name: '3D', exact: true }).click()
  await page.getByRole('button', { name: 'Map settings' }).click()
  const box = await choose(page, 'Limited')
  await expect(views(page)).toHaveCount(0)
  // the vehicle is a picture on a flat map
  const picture = page.locator('.screen:not(.away) [data-part="vehicle"]')
  await expect(picture).toBeVisible()
  const wind = box.getByRole('checkbox', { name: 'Wind', exact: true }), rain = box.getByRole('checkbox', { name: 'Rain', exact: true })
  await expect(wind).toBeDisabled()
  await expect(wind).not.toBeChecked()
  await expect(rain).toBeEnabled()
  await expect(rain).toBeChecked()
  for (const name of ['Clouds', 'Time of day']) {
    await expect(box.getByRole('combobox', { name })).toBeDisabled()
    await expect(box.getByRole('combobox', { name })).toHaveText('Off')
  }
  await choose(page, 'Full')
  await expect(views(page).getByRole('radio', { name: '2D', exact: true })).toBeChecked()
  await expect(picture).toHaveCount(0)
  await expect(wind).toBeChecked()
  await expect(box.getByRole('combobox', { name: 'Clouds' })).toHaveText('Decorative')
  await expect(box.getByRole('combobox', { name: 'Time of day' })).toHaveText('Day')
})

test.describe('Limited', () => {
  test.use({ settings: { Map_Quality: 'Limited' } })
  test('Re-center first brings the map back to the vehicle at the zoom it has, and then takes it to its own', async ({ started: { page } }) => {
    const map = page.getByRole('application', { name: 'Map', exact: true }), box = (await map.boundingBox())!, mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const button = page.getByRole('button', { name: 'Re-center' }), zoom = page.getByRole('slider', { name: 'Zoom' }), picture = page.locator('.screen:not(.away) [data-part="vehicle"]')
    /** how far the vehicle is from the middle of the map */
    const away = async () => { const at = (await picture.boundingBox())!; return Math.hypot(at.x + at.width / 2 - mid.x, at.y + at.height / 2 - mid.y) }
    await expect(button).toHaveAttribute('aria-pressed', /./)
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    for (let i = 0; i < 2; i++) { await page.getByRole('button', { name: 'Zoom in' }).click(); await page.waitForTimeout(400) }
    await expect(zoom).toHaveAttribute('aria-valuenow', '17')
    await page.mouse.move(mid.x - 150, mid.y + 60)
    await page.mouse.down()
    await page.mouse.move(mid.x + 150, mid.y + 60, { steps: 10 })
    await page.waitForTimeout(300)
    await page.mouse.up()
    await expect.poll(away).toBeGreaterThan(200)
    await button.click()
    await expect.poll(away).toBeLessThan(3)
    await expect(zoom).toHaveAttribute('aria-valuenow', '17')
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await button.click()
    await expect(zoom).toHaveAttribute('aria-valuenow', '15')
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(await away()).toBeLessThan(3)
  })
  test('nothing turns the map, and two fingers on a trackpad zoom it and no more', async ({ started: { page } }) => {
    await go(page, 'PLAN')
    const map = page.getByRole('application', { name: 'Plan map' }), box = (await map.boundingBox())!, mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    /** where one waypoint is, and from it the other: which is another way once the map is turned */
    const look = async () => {
      const [a, b] = await Promise.all(['Waypoint 2', 'Waypoint 5'].map(async (name) => (await map.getByRole('button', { name, exact: true }).boundingBox())!))
      return [a!.x, a!.y, b!.x - a!.x, b!.y - a!.y].map(Math.round)
    }
    await expect(map.getByRole('button', { name: 'Waypoint 5', exact: true })).toBeVisible()
    await page.waitForTimeout(1000)
    const [x, y, ...way] = await look()
    await page.mouse.move(mid.x - 100, mid.y)
    await page.mouse.down({ button: 'middle' })
    await page.mouse.move(mid.x + 100, mid.y + 60, { steps: 5 })
    await page.mouse.up({ button: 'middle' })
    await page.waitForTimeout(300)
    expect(await look()).toEqual([x, y, ...way])
    // two fingers up and aside, at the map's middle: which stays where it is, and all is further from it by as much
    for (let i = 0; i < 6; i++) {
      await map.locator('.maplibregl-canvas').evaluate((e, at) => e.dispatchEvent(new WheelEvent('wheel', { deltaX: 25, deltaY: -30, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true })), mid)
      await page.waitForTimeout(30)
    }
    await expect.poll(async () => (await look())[2]! / way[0]!).toBeGreaterThan(1.1)
    await page.waitForTimeout(500)
    const [x2, y2, ...way2] = await look(), by = way2[0]! / way[0]!
    expect(Math.abs(way2[1]! - way[1]! * by)).toBeLessThan(4)
    expect(Math.hypot((x2! - by * x!) / (1 - by) - mid.x, (y2! - by * y!) / (1 - by) - mid.y)).toBeLessThan(25)
    // nor its buttons, its menu and its settings
    await expect(page.getByRole('button', { name: 'North up' })).toHaveCount(0)
    await page.mouse.click(mid.x, mid.y - 130, { button: 'right' })
    await page.getByRole('menuitem', { name: 'Map Tool' }).hover()
    await expect(page.getByRole('menuitem', { name: 'Measure Distance' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Rotate Map' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await go(page, 'FLY')
    await page.getByRole('button', { name: 'Map settings' }).click()
    const trackpad = page.getByRole('dialog', { name: 'Map settings' }).getByRole('checkbox', { name: 'Trackpad controls' })
    await expect(trackpad).toBeDisabled()
    await expect(trackpad).not.toBeChecked()
  })
})
