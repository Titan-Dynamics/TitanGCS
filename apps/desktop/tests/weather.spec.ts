import { expect, framesPerSecond, go, shot, test } from './app.ts'

test.use({ query: 'fake=1' })

test('weather fields on the map survive the tilt and stop when disabled', async ({ started: { page } }) => {
  let offline = false
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (/INVALID_OPERATION|shader error/i.test(msg.text())) errors.push(msg.text()) })
  await page.route('https://api.open-meteo.com/**', async route => {
    if (offline) return route.abort()
    const count = new URL(route.request().url()).searchParams.get('latitude')!.split(',').length
    const time = Math.floor(Date.now() / 1000)
    const rows = Array.from({ length: count }, (_, i) => ({ current: {
      time, interval: 900, wind_speed_10m: 3 + i % 12, wind_direction_10m: 140 + i * 14,
      cloud_cover: 30 + i % 6 * 9, rain: i % 3 * .3, temperature_2m: 5 + i % 4 * 8,
    } }))
    await route.fulfill({ json: rows, headers: { 'access-control-allow-origin': '*' } })
  })
  const toggle = async () => {
    await page.getByRole('button', { name: 'Map Settings' }).click()
    await page.getByRole('dialog', { name: 'Map Settings' }).getByText('Weather', { exact: true }).click()
    await page.keyboard.press('Escape')
  }
  const status = page.locator('.weather[role=status]')
  await expect(status).toHaveCount(0)
  await toggle()
  await expect(status).toContainText('Open-Meteo')
  await expect(status).toContainText('Cloud cover')
  console.log('2D page frames/s', await framesPerSecond(page))
  await shot(page, 'weather-flat')
  const tilt = page.getByRole('radio', { name: '3D', exact: true })
  await tilt.click()
  await expect(tilt).toBeChecked()
  await expect(status).toContainText('Open-Meteo')
  await page.waitForTimeout(1800)
  await shot(page, 'weather-tilted')
  await page.getByRole('radio', { name: 'Chase', exact: true }).click()
  await page.waitForTimeout(1800)
  await shot(page, 'weather-sky')
  console.log('3D page frames/s', await framesPerSecond(page))
  await page.getByRole('button', { name: 'Map Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Map Settings' })
  for (const label of ['Temperature', 'Rain', 'Cloud cover', 'Wind']) {
    await settings.getByText(label, { exact: true }).click()
    if (label === 'Rain') await expect(status).toContainText('Cloud cover')
    if (label === 'Cloud cover') await expect(status).not.toContainText('Cloud cover')
  }
  await page.keyboard.press('Escape')
  await shot(page, 'weather-manual-sky')
  await go(page, 'PLAN')
  await expect(page.getByRole('application', { name: 'Plan map' }).getByRole('status').filter({ hasText: 'Open-Meteo' })).toBeVisible()
  await shot(page, 'weather-temperature')
  await go(page, 'FLY')
  await toggle()
  await expect(status).toHaveCount(0)
  offline = true
  await toggle()
  await expect(status).toContainText('Weather unavailable')
  expect(errors).toEqual([])
})
