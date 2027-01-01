import type { Page } from '@playwright/test'
import { away, expect, go, look, resize, setupPage, shot, SMOKE, test } from './app.ts'

const open = async (page: Page, title: string) => {
  await setupPage(page, title)
  const view = page.getByRole('region', { name: title, exact: true })
  await expect(view.getByRole('heading', { level: 2 })).toBeVisible()
  return view
}
const disarm = async (page: Page) => {
  await page.getByRole('button', { name: 'Armed', exact: true }).click()
  const really = page.getByRole('dialog').getByRole('button', { name: /Disarm/ })
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true }).or(really)).toBeVisible()
  if (await really.isVisible()) await really.click()
  await expect(page.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible()
}
// Hardware's, and those the maintainer put under Software (Flight Modes) and Optional (ESC Calibration, HW ID, ADSB)
const common = ['Sensor Calibration', 'Radio Calibration', 'Motor Setup', 'Servo Output', 'Serial Ports', 'Battery Monitor', 'FailSafe', 'Flight Modes', 'ESC Calibration', 'HW ID', 'ADS-B']
/** what asks and changes nothing: each is named, so that a new one has to be put here on purpose */
const reads = new Set(['params.list', 'params.read', 'params.readNames', 'ftp.read', 'compass.state', 'inspector.watch', 'inspector.last', 'host.configure'])
const calls = (page: Page) => page.evaluate(() => (globalThis as unknown as { fakeCalls: string[] }).fakeCalls)

for (const [craft, query, pages] of [['a quad', 'fake=1', ['Frame Type', ...common, 'Initial Tune Params']], ['a plane', 'fake=3', [...common, 'Control Surfaces']]] as const) {
  test.describe(craft, () => {
    test.use({ query })
    test('opening every page writes nothing and sends no command', async ({ started: { page } }) => {
      await go(page, 'SETUP')
      await page.evaluate(() => void ((globalThis as unknown as { fakeCalls: string[] }).fakeCalls.length = 0))
      for (const title of pages) {
        await open(page, title)
        if (process.env['TGCS_SHOTS']) await page.waitForTimeout(400).then(() => shot(page, `${craft}-${title}`))
      }
      // and leaving the last
      await go(page, 'FLY')
      await page.waitForTimeout(700)
      const made = [...new Set(await calls(page))]
      expect(made.filter((n) => n === 'vehicle.modes' ? false : /^(params\.write|vehicle|motor|outputs|accel|rc|transponder)/.test(n) || (n.startsWith('compass.') && n !== 'compass.state'))).toEqual([])
      expect(made.filter((n) => /^(params|compass|inspector|ftp|host)\./.test(n) && !reads.has(n))).toEqual([])
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  })
}

test.describe('what the pages do', () => {
  test.use({ query: 'fake=1' })
  test.beforeEach(async ({ started: { page } }) => {
    await disarm(page)
    await go(page, 'SETUP')
  })
  test('a motor spins only with the switch on, and Esc stops them', SMOKE, async ({ started: { page } }) => {
    const view = await open(page, 'Motor Setup')
    const spin = view.getByRole('button', { name: 'Spin motor A' })
    await expect(spin).toBeDisabled()
    await expect(view.getByRole('button', { name: 'Spin All' })).toBeDisabled()
    await view.getByRole('switch').click()
    await spin.click()
    await expect(view.getByRole('status')).toContainText('Motor A is spinning: front right')
    await page.keyboard.press('Escape')
    await expect(view.getByRole('status')).toHaveText('Stopped.')
    const made = await calls(page)
    expect([made.filter((n) => n === 'motor.test').length, made.includes('motor.stop')]).toEqual([1, true])
    // left while one spins, for long enough that it still does however slow the window is: it is stopped, and the switch is
    // off on coming back
    const duration = view.getByRole('spinbutton', { name: 'Duration' })
    await duration.fill('60')
    await duration.press('Enter')
    await spin.click()
    await open(page, 'HW ID')
    await expect.poll(async () => (await calls(page)).filter((n) => n === 'motor.stop').length).toBe(2)
    await open(page, 'Motor Setup')
    await expect(view.getByRole('switch')).not.toBeChecked()
    await expect(spin).toBeDisabled()
  })
  test('the six positions are taken one after another', async ({ started: { page } }) => {
    const view = await open(page, 'Sensor Calibration')
    await shot(page, 'accel')
    await view.getByRole('button', { name: 'Calibrate Accel' }).click()
    for (const where of ['level', 'on its left side', 'on its right side', 'nose down', 'nose up', 'on its back']) {
      await expect(view.getByText(`Place the vehicle ${where}`, { exact: true })).toBeVisible()
      if (where === 'nose down') await shot(page, 'accel-running')
      await view.getByRole('button', { name: 'Next', exact: true }).click()
    }
    await expect(view.getByText('Calibrated. Restart the flight controller now')).toBeVisible()
  })
  test('a motor is reversed by its tick, and asks for a restart', async ({ started: { page } }) => {
    const view = await open(page, 'Motor Setup'), reverse = view.getByRole('checkbox', { name: 'Reverse motor A' })
    await page.evaluate(() => void ((globalThis as unknown as { fakeCalls: string[] }).fakeCalls.length = 0))
    await expect(reverse).not.toBeChecked()
    await reverse.click()
    await expect(reverse).toBeChecked()
    await expect(view.getByRole('checkbox', { name: 'Reverse motor B' })).not.toBeChecked()
    await expect(view.getByRole('button', { name: 'Reboot' })).toBeVisible()
    await shot(page, 'motor-reversed')
    const made = await calls(page)
    // written, and nothing turned or restarted by it
    expect(made).toContain('params.write')
    expect(made.filter((n) => /^(motor|outputs|vehicle)\./.test(n))).toEqual([])
    await reverse.click()
    await expect(reverse).not.toBeChecked()
  })
  test('a frame writes its class and type, and asks for a restart', SMOKE, async ({ started: { page } }) => {
    const view = await open(page, 'Frame Type')
    await expect(view.getByRole('button', { name: "X, ArduPilot's order" })).toHaveAttribute('aria-pressed', 'true')
    await view.getByRole('button', { name: 'Hexa, 6 motors' }).click()
    await expect(view.getByRole('button', { name: 'Hexa, 6 motors' })).toHaveAttribute('aria-pressed', 'true')
    await expect(view.getByText('keeps to the frame it started with')).toBeVisible()
    await open(page, 'Motor Setup')
    await expect(page.getByRole('table', { name: 'Motors' }).getByRole('row')).toHaveCount(7)
  })
  test('Initial Tune shows the new values first and writes those that are ticked', async ({ started: { page } }) => {
    const view = await open(page, 'Initial Tune Params')
    await view.getByRole('button', { name: 'Calculate' }).click()
    await expect(view.getByRole('row', { name: 'INS_GYRO_FILTER' })).toContainText('46')
    expect((await calls(page)).includes('params.write')).toBe(false)
    await view.getByRole('checkbox', { name: 'Write BATT_LOW_VOLT' }).click()
    await view.getByRole('button', { name: 'Write the ticked ones' }).click()
    await expect(view.getByText(/parameters were written/)).toBeVisible()
    await expect(view.getByRole('row', { name: 'INS_GYRO_FILTER' })).toContainText('The same')
    await expect(view.getByRole('row', { name: 'BATT_LOW_VOLT' })).not.toContainText('The same')
  })
  test('an output is tested and stopped, and Equidistant moves both ends', async ({ started: { page } }) => {
    const view = await open(page, 'Servo Output')
    const trim = view.getByLabel('Trim of output 5', { exact: true })
    await view.getByRole('button', { name: 'Test output 5', exact: true }).click()
    // nothing of its row changes meanwhile
    for (const off of [trim, view.getByLabel('Function of output 5'), view.getByLabel('Test of output 5')]) await expect(off).toBeDisabled()
    await view.getByRole('button', { name: 'Stop testing output 5' }).click()
    await expect(view.getByRole('button', { name: 'Test output 5', exact: true })).toBeVisible()
    await expect(trim).toBeEnabled()
    await trim.fill('1600')
    await trim.press('Enter')
    await expect(view.getByLabel('Min of output 5')).toHaveValue('1200')
    await expect(view.getByLabel('Max of output 5')).toHaveValue('2000')
    // by 10: its arrow, and the keys from there
    await trim.locator('xpath=..').locator('.arrows button').first().click()
    await expect(trim).toHaveValue('1610')
    await expect(view.getByLabel('Min of output 5')).toHaveValue('1210')
    await page.keyboard.press('ArrowDown')
    await expect(trim).toHaveValue('1600')
    await expect(view.getByLabel('Max of output 5')).toHaveValue('2000')
    // and the buttons beside its slider
    const row = view.getByRole('row', { name: 'Output 5', exact: true })
    await row.getByRole('button', { name: 'Increase' }).click()
    await expect(trim).toHaveValue('1610')
    await row.getByRole('button', { name: 'Decrease' }).click()
    await expect(trim).toHaveValue('1600')
  })
  test('a function is found by typing in its long list', async ({ started: { page } }) => {
    const view = await open(page, 'Servo Output'), of = view.getByLabel('Function of output 5')
    await of.click()
    const options = page.getByRole('option')
    await expect.poll(() => options.count()).toBeGreaterThan(30)
    await page.keyboard.type('camera trig')
    await expect(options.first()).toContainText(/Camera ?Trigger/)
    await expect.poll(() => options.count()).toBe(1)
    await page.keyboard.press('Enter')
    await expect(options).toHaveCount(0)
    await expect(of).toContainText(/Camera ?Trigger/)
    await expect(of).toBeFocused()
    // and Escape leaves it as it is
    await of.click()
    await page.keyboard.type('mount')
    await page.keyboard.press('Escape')
    await expect(options).toHaveCount(0)
    await expect(of).toContainText(/Camera ?Trigger/)
  })
  test('the numbers of an output go only where the keys take them while they are written', async ({ started: { page } }) => {
    const view = await open(page, 'Servo Output')
    await view.getByLabel('Trim of output 5', { exact: true }).focus()
    await page.evaluate(() => {
      const g = globalThis as unknown as { seen: string[] }, of = (n: string) => document.querySelector<HTMLInputElement>(`[aria-label="${n}"]`)!.value
      g.seen = []
      const look = () => {
        const now = ['Min of output 5', 'Trim of output 5', 'Max of output 5', 'Offset of output 5, µs'].map(of).join(' ')
        if (g.seen.at(-1) !== now) g.seen.push(now)
        requestAnimationFrame(look)
      }
      look()
    })
    // each after the one before began to be written
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('ArrowUp')
      await page.waitForTimeout(380)
    }
    await page.waitForTimeout(900)
    expect(await page.evaluate(() => (globalThis as unknown as { seen: string[] }).seen)).toEqual([0, 10, 20, 30, 40, 50].map((d) => `${1100 + d} ${1500 + d} ${1900 + d} 400`))
  })
  test('the radio calibration is taken step by step, and leaving it writes nothing', SMOKE, async ({ started: { page } }) => {
    const view = await open(page, 'Radio Calibration')
    await view.getByRole('button', { name: 'Calibrate Radio' }).click()
    await expect(view.getByText('Move everything to its limits', { exact: true })).toBeVisible()
    await open(page, 'HW ID')
    await open(page, 'Radio Calibration')
    await expect(view.getByRole('button', { name: 'Calibrate Radio' })).toBeVisible()
    expect((await calls(page)).includes('params.write')).toBe(false)
  })
  test('a port takes another protocol once it is written, and a restart is offered then', async ({ started: { page } }) => {
    const view = await open(page, 'Serial Ports')
    await expect(view.getByText('Applies on reboot')).toBeVisible()
    await view.getByLabel('Protocol of SERIAL4').click()
    await page.getByRole('option', { name: 'RCIN' }).click()
    await expect(view.getByLabel('Protocol of SERIAL4')).toContainText('RCIN')
    // kept until Write, as the Parameters page keeps a change: nothing has gone to the vehicle, and there is nothing to reboot for
    expect((await calls(page)).includes('params.write')).toBe(false)
    await expect(view.getByRole('button', { name: 'Reboot', exact: true })).toHaveCount(0)
    await view.getByRole('button', { name: /^Write/ }).click()
    await expect.poll(async () => (await calls(page)).includes('params.write')).toBe(true)
    await expect(view.getByRole('button', { name: 'Reboot', exact: true })).toBeVisible()
    await expect(view.getByLabel('Protocol of SERIAL4')).toContainText('RCIN')
  })
  test('a position of the switch takes a mode and Simple', async ({ started: { page } }) => {
    const view = await open(page, 'Flight Modes')
    await view.getByRole('row', { name: 'Flight Mode 1' }).getByRole('combobox').click()
    await page.getByRole('option', { name: 'Loiter', exact: true }).click()
    const simple = view.getByRole('checkbox', { name: 'Simple Mode 1', exact: true })
    await simple.click()
    await expect(simple).toBeChecked()
  })
  test('a narrow window keeps every page inside it', async ({ started: { page } }) => {
    await resize(page, 1024, 700)
    for (const title of ['Frame Type', ...common, 'Initial Tune Params']) {
      const view = await open(page, title)
      const over = await view.locator('.scroll:visible').first().evaluate((e) => e.scrollWidth - e.clientWidth)
      expect(over, title).toBeLessThanOrEqual(1)
      if (process.env['TGCS_SHOTS']) await shot(page, `narrow-${title}`)
    }
    await look(page, 'light')
    await away(page)
    await open(page, 'FailSafe')
    await shot(page, 'setup-failsafe-narrow-light')
  })
})

test.describe("a plane's motor", () => {
  test.use({ query: 'fake=3' })
  test('is not reversed where its output is not DShot, and says so', async ({ started: { page } }) => {
    await disarm(page)
    await go(page, 'SETUP')
    const view = await open(page, 'Motor Setup'), reverse = view.getByRole('checkbox', { name: 'Reverse Motor' })
    await page.evaluate(() => void ((globalThis as unknown as { fakeCalls: string[] }).fakeCalls.length = 0))
    await reverse.click()
    await expect(page.getByText(/isn.t set to DShot/)).toBeVisible()
    await expect(reverse).not.toBeChecked()
    expect(await calls(page)).not.toContain('params.write')
  })
  test('spins only with the switch on and after the warning, and is stopped', async ({ started: { page } }) => {
    await disarm(page)
    await go(page, 'SETUP')
    const view = await open(page, 'Motor Setup'), spin = view.getByRole('button', { name: 'Spin Motor' }), drives = async () => (await calls(page)).filter((n) => n === 'outputs.drive').length
    await expect(spin).toBeDisabled()
    await view.getByRole('switch').click()
    await spin.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    expect(await drives()).toBe(0)
    await view.getByLabel('Duration').fill('20')
    await view.getByLabel('Duration').press('Enter')
    await spin.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click()
    await expect(view.getByRole('status')).toHaveText('Motor is spinning')
    await page.keyboard.press('Escape')
    await expect(view.getByRole('status')).toHaveText('Ready.')
    expect([await drives(), (await calls(page)).includes('outputs.stop')]).toEqual([1, true])
  })
})
