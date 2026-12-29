/** The welcome's demo flight: a simulated plane in Auto with its mission, armed by the button that is pointed at, and the tour from there. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, shot, test } from './app.ts'

test.skip(!process.env['TGCS_DEMO'] && !existsSync(join(import.meta.dirname, '../resources/sitl', `${process.platform}-${process.arch}`)), 'no simulator comes with the app for this computer: TGCS_DEMO=1 downloads one')
test.setTimeout(300_000)
// one that is downloaded needs the network, which the tests are without otherwise
test.use({ query: 'welcome=1', ...(process.env['TGCS_DEMO'] && { settings: { offline: 'False' } }) })
test('the welcome starts a plane that takes off when it is armed, and points at what to do from there', async ({ started: { page } }) => {
  await expect(page.getByRole('dialog', { name: 'Welcome to TitanGCS' })).toBeVisible()
  await shot(page, 'demo-welcome')
  await page.getByRole('button', { name: 'Try demo' }).click()
  const hint = page.locator('.coach')
  await expect(hint).toBeVisible({ timeout: 120_000 })
  await expect(hint).toContainText('Click to arm and take off', { timeout: 90_000 })
  await expect(page.getByRole('button', { name: 'Flight mode: Auto' })).toBeVisible()
  await shot(page, 'demo-hint')
  await page.getByRole('button', { name: 'Disarmed', exact: true }).click()
  await page.getByRole('button', { name: 'Arm', exact: true }).click()
  // at once: it isn't pointed at before it can be
  await expect(page.getByRole('button', { name: 'Armed', exact: true })).toBeVisible({ timeout: 8000 })
  // at the speed of a clock, though it started faster: half a minute up is a few hundred meters, and not kilometers
  const height = async () => Number(/^(-?\d+(\.\d+)?) m$/.exec(await page.locator('.fly-where button.pill .note').innerText())?.[1] ?? NaN)
  await expect.poll(height, { timeout: 60_000 }).toBeGreaterThan(40)
  // its views are pointed at once it is up, each until it was chosen or passed over
  const view = (name: string) => page.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name, exact: true })
  await expect(hint).toContainText('Follow it in Chase')
  await shot(page, 'demo-flying')
  await view('Chase').click()
  await expect(hint).toContainText('See what it sees in FPV')
  await hint.getByRole('button', { name: 'Skip' }).click()
  await expect(hint).toContainText('Click the map, then Go here')
  const map = page.getByRole('application', { name: 'Map', exact: true }), at = (await map.boundingBox())!
  await map.click({ position: { x: at.width * 0.5, y: at.height * 0.75 } })
  await page.getByRole('menuitem', { name: 'Go here' }).click()
  await page.getByRole('dialog', { name: 'Enter Guided Mode Alt' }).getByRole('button', { name: 'OK' }).click()
  await expect(hint).toContainText('Switch modes here', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Flight mode: Guided' }).click()
  await page.getByRole('dialog', { name: 'Flight modes' }).getByRole('option').filter({ has: page.getByText('RTL', { exact: true }) }).click()
  await expect(hint).toContainText('Disconnect here to stop the simulator', { timeout: 15_000 })
  await shot(page, 'demo-tour-end')
  await hint.getByRole('button', { name: 'Done' }).click()
  await expect(hint).toHaveCount(0)
  // the simulated transmitter tells of its link, as at a start from the SITL screen
  await page.getByRole('tab', { name: 'Status', exact: true }).click()
  await page.getByLabel('Search the status values').fill('mlrs_')
  await expect(page.getByRole('listitem').filter({ hasText: 'mlrs_mode' })).toContainText('200HzF', { timeout: 10_000 })
  await expect(page.getByRole('listitem').filter({ hasText: 'mlrs_rssi_up1' })).toContainText(/-\d+/)
  await shot(page, 'demo-link')
})
