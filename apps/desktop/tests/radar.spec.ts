/** The ADSB radar over FLY's map, of made-up aircraft all round a made-up quad. */
import { expect, look, shot, test } from './app.ts'

test.use({ query: 'fake=1&traffic=around', settings: { enableadsb: 'True' } })
// each view is waited for
test.setTimeout(90_000)

test('the radar is over the map in every view, and comes and goes with the ADSB tick', async ({ started: { page } }) => {
  const radar = page.getByRole('group', { name: 'ADS-B radar' })
  await expect(radar).toBeVisible()
  // how much of it is of a color, apart from its middle, where the vehicle and those right beside it are
  const share = (color: 'red' | 'yellow' | 'green') => radar.locator('canvas').evaluate((el: HTMLCanvasElement, color) => {
    const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height, { colorSpace: 'srgb' }), half = el.width / 2
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      const x = (i / 4) % el.width - half, y = Math.floor(i / 4 / el.width) - half
      if (Math.hypot(x, y) < half * 0.1 || data[i + 3]! < 90) continue
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
      if (b < 70 && (color === 'red' ? r > 200 && g < 60 : color === 'green' ? g > 200 && r < g - 25 : r > 200 && g > 90 && r >= g)) n++
    }
    return n
  }, color)
  const views = page.getByRole('radiogroup', { name: 'View' })
  for (const view of ['2D', '3D', 'Chase', 'FPV']) {
    await views.getByRole('radio', { name: view, exact: true }).click()
    await page.waitForTimeout(2500)
    await expect(radar).toBeVisible()
    // by how far they are, the same in every view
    for (const color of ['red', 'yellow', 'green'] as const) await expect.poll(() => share(color), color).toBeGreaterThan(8)
    await shot(page, `radar-${view.toLowerCase()}`)
  }
  const tick = page.getByRole('checkbox', { name: 'ADS-B', exact: true })
  await tick.click()
  await expect(radar).toHaveCount(0)
  await tick.click()
  await expect(radar).toBeVisible()
})

test('the radar is dragged to the map’s top or its foot, whichever is nearer, stays there, and a press still makes it large', async ({ started: { page }, relaunch }) => {
  const radar = page.getByRole('group', { name: 'ADS-B radar' }), open = radar.getByRole('button', { name: 'Enlarge the radar' })
  const at = async () => (await radar.boundingBox())!
  await expect(open).toBeVisible()
  const foot = await at(), map = (await page.getByRole('application', { name: 'Map', exact: true }).boundingBox())!
  const drag = async (to: number) => {
    const r = await at()
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width / 2 - 90, to, { steps: 6 })
    // up and down only
    expect((await at()).x).toBe(foot.x)
    await page.mouse.up()
  }
  await drag(map.y + map.height * 0.6)
  await expect.poll(async () => (await at()).y).toBeCloseTo(foot.y, 0)
  await drag(map.y + map.height * 0.3)
  // once it has glided there: under the mission's strip
  await expect.poll(async () => Math.round((await at()).y - map.y)).toBe(56)
  // the large one is where the small one was
  await open.click()
  await expect(radar.getByRole('button', { name: 'Close the radar' })).toBeVisible()
  await expect.poll(async () => { const r = await at(); return Math.round(r.y - map.y) + ' ' + (r.height > 200 && r.y + r.height <= map.y + map.height / 2 + 1) }).toBe('12 true')
  const again = (await relaunch()).page.getByRole('group', { name: 'ADS-B radar' })
  // at the top still: the side it was dragged to is kept, not the pixel
  await expect.poll(async () => { const r = await again.boundingBox(); return r !== null && r.y - map.y < 80 }).toBe(true)
})

test('a press makes the radar large, with a zoom of its own, and one beside it small again', async ({ started: { page } }) => {
  const radar = page.getByRole('group', { name: 'ADS-B radar' }), map = page.locator('.map', { has: radar }), open = radar.getByRole('button', { name: 'Enlarge the radar' })
  const zoom = map.getByRole('slider', { name: 'Zoom' }), was = await zoom.getAttribute('aria-valuenow')
  const large = async () => {
    await open.click()
    await expect.poll(async () => {
      const [r, m] = [(await radar.boundingBox())!, (await map.boundingBox())!]
      return [Math.round(m.x + m.width - r.x - r.width), Math.round(m.y + m.height - r.y - r.height), Math.round(r.width - m.width / 2), Math.round(r.height - m.height / 2)]
    }).toEqual([12, 12, -12, -12])
  }
  await large()
  await page.waitForTimeout(500)
  await shot(page, 'radar-large')
  await expect(radar).toContainText('20 km')
  await radar.getByRole('button', { name: 'Radar nearer' }).click()
  await expect(radar).toContainText('10 km')
  await radar.locator('canvas').hover()
  await page.mouse.wheel(0, -200)
  await expect(radar).toContainText('6.7 km')
  await page.waitForTimeout(600)
  await shot(page, 'radar-large-near')
  expect(await zoom.getAttribute('aria-valuenow')).toBe(was)
  await radar.getByRole('button', { name: 'Close the radar' }).click()
  await expect(open).toBeVisible()
  await large()
  await page.keyboard.press('Escape')
  await expect(open).toBeVisible()
  // beside it: the map does nothing with that press
  await large()
  const m = (await map.boundingBox())!
  await page.mouse.click(m.x + m.width * 0.3, m.y + m.height * 0.4)
  await expect(open).toBeVisible()
  await page.waitForTimeout(600)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect.poll(async () => { const r = (await radar.boundingBox())!; return Math.abs(r.width - r.height) < 1 && r.width < 200 }).toBe(true)
})

test.describe('with Recon', () => {
  test.use({ settings: { enableadsb: 'True', ui_theme_id: 'recon' } })
  test('the aircraft are corners in its own colors', async ({ started: { page } }) => {
    const views = page.getByRole('radiogroup', { name: 'View' })
    for (const view of ['2D', '3D', 'Chase', 'FPV']) {
      await views.getByRole('radio', { name: view, exact: true }).click()
      await page.waitForTimeout(2500)
      await shot(page, `radar-recon-${view.toLowerCase()}`)
    }
    await page.getByRole('button', { name: 'Enlarge the radar' }).click()
    await page.waitForTimeout(800)
    await shot(page, 'radar-recon-large')
  })
})

for (const theme of ['td', 'recon', 'glacier', 'neon-dusk'])
  test.describe(`light, with ${theme}`, () => {
    test.use({ settings: { enableadsb: 'True', ui_theme_id: theme } })
    test('the radar is on the glass of the map\'s buttons, in light and in dark', async ({ started: { page } }) => {
      const radar = page.getByRole('group', { name: 'ADS-B radar' }), button = page.getByRole('button', { name: 'Map settings' })
      const ground = async () => Promise.all([radar, button].map((of) => of.evaluate((el) => { const s = getComputedStyle(el); return `${s.backgroundColor} ${s.backdropFilter}` })))
      const same = async () => { const [a, b] = await ground(); expect(a).toBe(b) }
      await look(page, 'light')
      await same()
      await page.waitForTimeout(1500)
      await shot(page, `radar-light-${theme}`)
      await page.getByRole('button', { name: 'Enlarge the radar' }).click()
      await page.waitForTimeout(800)
      await shot(page, `radar-light-${theme}-large`)
      await page.keyboard.press('Escape')
      await look(page, 'dark')
      await same()
    })
  })

test.describe('with no aircraft', () => {
  test.use({ query: 'fake=1&traffic=none' })
  test('the radar is not there', async ({ started: { page } }) => {
    await expect(page.getByRole('checkbox', { name: 'ADS-B', exact: true })).toBeChecked()
    await page.waitForTimeout(1500)
    await expect(page.getByRole('group', { name: 'ADS-B radar' })).toHaveCount(0)
  })
})
