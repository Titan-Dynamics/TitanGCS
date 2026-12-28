import type { Page } from '@playwright/test'
import { expect, framesPerSecond, go, shot, test } from './app.ts'

test.use({ query: 'fake=1' })
const zoom = async (page: Page, by: number, times: number) => {
  for (let i = 0; i < times; i++) { await page.mouse.wheel(0, by); await page.waitForTimeout(50) }
  await page.waitForTimeout(2000)
}

test.setTimeout(60_000)
test('weather fields on the map survive the tilt and stop when disabled', async ({ started: { page } }) => {
  let offline = false, asked = 0
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (/INVALID_OPERATION|shader error/i.test(msg.text())) errors.push(msg.text()) })
  await page.route('https://api.open-meteo.com/**', async route => {
    if (offline) return route.abort()
    asked++
    const count = new URL(route.request().url()).searchParams.get('latitude')!.split(',').length
    const time = Math.floor(Date.now() / 1000)
    const rows = Array.from({ length: count }, (_, i) => ({ current: {
      time, interval: 900, wind_speed_10m: 3 + i % 12, wind_direction_10m: (140 + i * 14) % 360,
      cloud_cover: 30 + i % 6 * 9, rain: i % 3 * .3, temperature_2m: 5 + i % 4 * 8,
    } }))
    await route.fulfill({ json: rows, headers: { 'access-control-allow-origin': '*' } })
  })
  // a pixel of cloud at -16 °C, wherever there is a satellite
  await page.route('https://gibs.earthdata.nasa.gov/**', route => offline ? route.abort() : route.fulfill({
    contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYv38/AAR+Aj7seFJRAAAAAElFTkSuQmCC', 'base64'),
    headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'layer-time-actual', 'layer-time-actual': new Date(Math.floor(Date.now() / 600_000 - 4) * 600_000).toISOString().replace('.000Z', 'Z') },
  }))
  await page.route('https://view.eumetsat.int/**', route => route.abort())
  // heavy rain, wherever there is a radar, and that is everywhere
  let radar = 0
  await page.route('https://api.rainviewer.com/**', route => offline ? route.abort() : route.fulfill({
    json: { host: 'https://tilecache.rainviewer.com', radar: { past: [{ time: Math.floor(Date.now() / 600_000) * 600, path: '/v2/radar/abc' }] } }, headers: { 'access-control-allow-origin': '*' },
  }))
  await page.route('https://tilecache.rainviewer.com/**', route => {
    if (offline) return route.abort()
    radar++
    const body = route.request().url().includes('/coverage/') ? 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4//8/AwAI/AL+p5qgoAAAAABJRU5ErkJggg==' : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4/47hPwAHygLtsx9GygAAAABJRU5ErkJggg=='
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(body, 'base64'), headers: { 'access-control-allow-origin': '*' } })
  })
  const toggle = async () => {
    await page.getByRole('button', { name: 'Map Settings' }).click()
    await page.getByRole('dialog', { name: 'Map Settings' }).getByText('Weather', { exact: true }).click()
    await page.keyboard.press('Escape')
  }
  // what the weather on the map is from; nothing of it is written there
  const map = page.getByRole('application', { name: 'Map', exact: true }).locator('[data-weather]')
  const all = 'forecast satellites radar'
  await expect(map).toHaveCount(0)
  await toggle()
  await expect(map).toHaveAttribute('data-weather', all)
  console.log('2D page frames/s', await framesPerSecond(page))
  await shot(page, 'weather-flat')
  // zooming asks for a few areas once, takes nothing away meanwhile, and on the way back asks for nothing
  const box = (await page.getByRole('application', { name: 'Map', exact: true }).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.evaluate(() => {
    const w = window as unknown as { gone: string[] }
    w.gone = []
    const map = document.querySelector<HTMLElement>('[data-weather]')!
    new MutationObserver(() => { const has = map.dataset['weather'] ?? 'nothing'
      if (has !== 'forecast satellites radar') w.gone.push(has) }).observe(map, { attributes: true, attributeFilter: ['data-weather'] })
  })
  asked = 0
  await zoom(page, 480, 26)
  await shot(page, 'weather-wide')
  expect(asked).toBeLessThanOrEqual(8)
  const out = asked
  await zoom(page, -480, 26)
  expect(asked - out).toBeLessThanOrEqual(2)
  expect(await page.evaluate(() => (window as unknown as { gone: string[] }).gone)).toEqual([])
  console.log('asked on the way out and back', out, asked - out)
  const tilt = page.getByRole('radio', { name: '3D', exact: true })
  await tilt.click()
  await expect(tilt).toBeChecked()
  await expect(map).toHaveAttribute('data-weather', all)
  await page.waitForTimeout(1800)
  await shot(page, 'weather-tilted')
  await page.getByRole('radio', { name: 'Chase', exact: true }).click()
  await page.waitForTimeout(1800)
  await shot(page, 'weather-sky')
  console.log('3D page frames/s', await framesPerSecond(page))
  await page.getByRole('button', { name: 'Map Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Map Settings' })
  for (const label of ['Rain', 'Cloud cover']) {
    await settings.getByText(label, { exact: true }).click()
    if (label === 'Rain') await expect(map).toHaveAttribute('data-weather', 'forecast satellites')
    if (label === 'Cloud cover') await expect(map).toHaveAttribute('data-weather', 'forecast')
  }
  await page.keyboard.press('Escape')
  await shot(page, 'weather-manual-sky')
  await go(page, 'PLAN')
  await expect(page.getByRole('application', { name: 'Plan map' }).locator('[data-weather]')).toHaveAttribute('data-weather', /forecast/)
  await shot(page, 'weather-plan')
  await go(page, 'FLY')
  await toggle()
  await expect(map).toHaveCount(0)
  offline = true
  await toggle()
  // what was fetched is kept, also with the overlay turned off and on
  await expect(map).toHaveAttribute('data-weather', /forecast/)
  // the service allows 100 a minute
  expect(radar).toBeLessThan(100)
  expect(errors).toEqual([])
})
