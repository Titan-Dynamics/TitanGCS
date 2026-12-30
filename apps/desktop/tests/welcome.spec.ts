/** The first start's window: what its pictures turn on and choose. Its demo flight: demo-flight.sitl.spec.ts. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './app.ts'

test.use({ query: 'welcome=1' })
test('the welcome turns ADS-B and the weather on by their pictures, chooses a theme by its cut, has the units, and a press beside it closes it', async ({ started: { page, userData } }) => {
  const box = page.getByRole('dialog', { name: 'Welcome to TitanGCS' })
  const kept = async () => JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, string>
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--cy'))
  const first = await accent()
  // a press anywhere on a tile is one on its switch
  await box.locator('.wtile img').nth(0).click()
  await expect(box.getByRole('switch', { name: 'ADS-B traffic' })).toBeChecked()
  await box.getByRole('switch', { name: 'Weather' }).click()
  await expect(box.getByRole('switch', { name: 'Weather' })).toBeChecked()
  // the themes are cuts of one picture, all as wide: the fifth of seven, which opens under the pointer
  const cuts = (await box.getByRole('radiogroup', { name: 'Theme' }).boundingBox())!
  await page.mouse.click(cuts.x + cuts.width * 0.64, cuts.y + cuts.height / 2)
  await expect(box.getByRole('radio', { name: 'Glacier' })).toBeChecked()
  // it stays open under a mouse that rests, also once the theme has spread over the page
  await page.waitForTimeout(1200)
  const wide = await box.getByRole('radio', { name: 'Glacier' }).evaluate((e) => { const x = [...getComputedStyle(e).clipPath.matchAll(/(-?[\d.]+)% 0/g)].map((m) => Number(m[1])); return x[1]! - x[0]! })
  expect(wide).toBeGreaterThan(30)
  // and from there each of the others can be reached, the open one beside it
  const reach = (x: number) => page.mouse.move(cuts.x + cuts.width * x, cuts.y + cuts.height / 2, { steps: 12 })
  // the middle of each, of ten and a half widths: the open one before it has four and a half
  for (const [x, name] of [[0.5 / 10.5, 'Titan Dynamics'], [10 / 10.5, 'Dark Rouge'], [2.5 / 10.5, 'Recon'], [8 / 10.5, 'Glacier']] as const) {
    // a theme that spreads over the page takes the mouse meanwhile
    await expect(async () => {
      await reach(x)
      await page.waitForTimeout(400)
      await page.mouse.down()
      await page.mouse.up()
      await expect(box.getByRole('radio', { name })).toBeChecked({ timeout: 1000 })
    }).toPass()
  }
  await expect.poll(accent).not.toBe(first)
  // its list is still coming down when it is first there: until the one pressed was Feet
  const altitude = box.getByRole('combobox', { name: 'Altitude' })
  await expect(async () => {
    await altitude.click()
    await page.getByRole('option', { name: 'Feet', exact: true }).click()
    await expect(altitude).toHaveText('Feet', { timeout: 1000 })
  }).toPass()
  // a press on it is not one beside it
  await box.getByRole('heading', { name: 'TitanGCS' }).click()
  await expect(box).toBeVisible()
  await expect(box.getByRole('button', { name: 'Close' })).toBeVisible()
  await page.mouse.click(8, 8)
  await expect(box).toHaveCount(0)
  await expect.poll(async () => { const s = await kept(); return [s['enableadsb'], s['Weather_Wind'], s['Weather_Clouds'], s['Weather_Rain'], s['ui_theme_id'], s['altunits'], s['welcomed']] }).toEqual(['True', 'True', 'Realtime', 'True', 'glacier', 'Feet', 'True'])
  await expect(page.getByRole('checkbox', { name: 'ADS-B', exact: true })).toBeChecked()
})
