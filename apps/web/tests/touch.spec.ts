/** The app on a phone and a tablet, with a made-up vehicle. */
import type { Page } from '@playwright/test'
import { expect, shot, test } from './app.ts'
import { hold, slide } from './touch.ts'

/** With a made-up vehicle, in the mobile interface: a tablet has it where it is chosen. */
async function open(page: Page, url: string): Promise<void> {
  await page.evaluate(() => localStorage.setItem('tgcs:settings', JSON.stringify({ Interface_Form: 'Mobile' })))
  await page.goto(`${url}?fake=1&quiet=1`)
}

const sizes = { phone: [412, 915], 'phone on its side': [915, 412], tablet: [1280, 800], 'tablet upright': [800, 1280], 'small tablet': [960, 600] } as const
for (const [name, [width, height]] of Object.entries(sizes)) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })
    test('every screen is within reach, nothing runs off it, and what is pressed is large enough', async ({ app: { page, url, errors } }) => {
      await open(page, url)
      const foot = page.getByRole('navigation', { name: 'Screens' })
      await foot.waitFor()
      await expect(page.locator('[data-part="vehicle-state"]')).toContainText('Auto')
      for (const screen of ['FLY', 'PLAN', 'SETUP', 'TOOLS', ...(name.startsWith('phone') ? ['MORE'] : ['SETTINGS'])]) {
        await foot.getByRole('button', { name: screen, exact: true }).tap()
        await page.waitForTimeout(500)
        const wrong = await page.evaluate(() => {
          const out: string[] = []
          if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide`)
          for (const b of document.querySelectorAll<HTMLElement>('.tbar button, .tfoot button, .trow button, .tmap, .tmore, .tcard')) {
            const r = b.getBoundingClientRect()
            if (r.width > 0 && (r.width < 44 || r.height < 44)) out.push(`${b.className} "${b.textContent}" is ${Math.round(r.width)} × ${Math.round(r.height)}`)
          }
          return out
        })
        expect(wrong, screen).toEqual([])
        await shot(page, `touch-${name}-${screen}`)
      }
      expect(errors.filter((e) => !e.includes('The fake vehicle does not do') && !e.includes('404'))).toEqual([])
    })
  })
}
for (const [name, width, height, columns] of [['phone', 440, 760, 1], ['small phone', 360, 780, 1], ['tablet', 1280, 800, 3]] as const)
  test.describe(`Map Settings on a ${name}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })
    test('is as wide as its window', async ({ app: { page, url } }) => {
      await open(page, url)
      await page.locator('.tmap', { hasText: 'Map' }).first().tap()
      const box = page.getByRole('dialog', { name: 'Map settings' })
      await expect(box).toBeVisible()
      await page.waitForTimeout(500)
      const { off, lefts } = await box.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return {
          off: [...el.querySelectorAll<HTMLElement>('button, input, label, span')].filter((x) => { const b = x.getBoundingClientRect(); return b.width > 0 && (b.right > r.right + 0.5 || b.left < r.left - 0.5) }).map((x) => x.getAttribute('aria-label') ?? x.textContent),
          lefts: new Set([...el.querySelectorAll('.mapset .card')].map((x) => Math.round(x.getBoundingClientRect().left))).size,
        }
      })
      expect(off).toEqual([])
      expect(lefts).toBe(columns)
      await shot(page, `map-settings-${name}`)
      for (const [i, title] of ['Other vehicles', 'Airports', 'Mission progress', 'Smooth movement'].entries()) {
        await box.getByText(title, { exact: true }).scrollIntoViewIfNeeded()
        await shot(page, `map-settings-${name}-${i + 2}`)
      }
    })
  })
test.describe('SETTINGS on a phone', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true })
  test('have nothing that does nothing there, and Search finds none of it', async ({ app: { page, url } }) => {
    await open(page, url)
    await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'MORE' }).tap()
    await page.getByRole('button', { name: 'SETTINGS' }).tap()
    await expect(page.getByRole('combobox', { name: 'Light or dark' })).toBeVisible()
    for (const name of ['Page transitions', 'HUD shape']) await expect(page.getByRole('combobox', { name })).toHaveCount(0)
    await expect(page.getByText('Auto hide left panel when connected')).toHaveCount(0)
    await expect(page.getByRole('list', { name: 'Keyboard shortcuts' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Search everything' }).tap()
    const find = page.getByRole('combobox', { name: 'Search everything' }), found = page.getByRole('option')
    await find.fill('telemetry rates')
    await expect(found.first()).toBeVisible()
    for (const name of ['page transitions', 'hud shape', 'open the connection without']) {
      await find.fill(name)
      await expect(found, name).toHaveCount(0)
    }
  })
})
test.describe('commands', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true })
  test('a mode goes at the end of the slide, and not when it is let go sooner, taken away or canceled', async ({ app: { page, url } }) => {
    await open(page, url)
    const state = page.locator('[data-part="vehicle-state"]'), rtl = page.getByRole('button', { name: 'RTL', exact: true })
    await expect(state).toContainText('Auto')
    await rtl.tap()
    await slide(page, 'Slide to RTL', 0.8)
    await slide(page, 'Slide to RTL', 1, 'cancel')
    await page.waitForTimeout(500)
    await expect(state).toContainText('Auto')
    await page.locator('[data-part="command-row"]').getByRole('button', { name: 'Cancel' }).tap()
    await expect(page.getByRole('button', { name: 'Slide to RTL' })).toHaveCount(0)
    await expect(state).toContainText('Auto')
    await rtl.tap()
    await slide(page, 'Slide to RTL')
    await expect(state).toContainText('RTL')
    // the mission's waypoints stay apart along the whole width
    const marks = await page.locator('.tstrip [data-part="mission-mark"]').evaluateAll((all) => all.map((m) => m.getBoundingClientRect().left))
    expect(marks.at(-1)! - marks[0]!).toBeGreaterThan(330)
    // Loiter stops it: one tap
    await page.getByRole('button', { name: 'Loiter', exact: true }).tap()
    await expect(state).toContainText('Loiter')
  })
})
test.describe('a tap on the map', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true })
  test('is a click: FLY’s menu for that point, and a waypoint in PLAN; one that closes something does only that', async ({ app: { page, url } }) => {
    await open(page, url)
    const map = page.getByRole('application', { name: 'Map', exact: true }), menu = page.getByRole('menu', { name: 'Map' })
    await expect(page.locator('[data-part="vehicle-state"]')).toContainText('Auto')
    await map.locator('canvas').first().waitFor()
    const place = async (of = map) => { const b = (await of.boundingBox())!; return [b.x + b.width * 0.6, b.y + b.height * 0.3] as const }
    const [x, y] = await place()
    await page.touchscreen.tap(x, y)
    await expect(menu.getByRole('menuitem', { name: 'Go here' })).toBeVisible()
    await shot(page, 'touch-tap-fly')
    await page.touchscreen.tap(x, 60)
    await expect(menu).toHaveCount(0)
    await page.waitForTimeout(500)
    await expect(menu).toHaveCount(0)
    // the ring of a finger held there, and a tap beside it
    await hold(page, x, y)
    const ring = page.getByRole('group', { name: 'Commands for this point' })
    await expect(ring).toBeVisible()
    await page.touchscreen.tap(20, y)
    await expect(ring).toHaveCount(0)
    await page.waitForTimeout(500)
    await expect(menu).toHaveCount(0)
    // it goes nowhere before the slide
    await page.touchscreen.tap(x, y)
    await menu.getByRole('menuitem', { name: 'Go here' }).tap()
    await expect(page.getByRole('button', { name: /^Slide to / })).toBeVisible()

    await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'PLAN', exact: true }).tap()
    const plan = page.getByRole('application', { name: 'Plan map' }), waypoints = plan.locator('[data-part="waypoint"]')
    await plan.locator('canvas').first().waitFor()
    await page.waitForTimeout(500)
    const before = await waypoints.count(), [px, py] = await place(plan)
    await page.touchscreen.tap(px, py)
    await expect(waypoints).toHaveCount(before + 1)
    await shot(page, 'touch-tap-plan')
  })
})
for (const [name, width, form, scale] of [['a phone', 412, 'phone', 0.75], ['a wide phone', 480, 'phone', 0.75], ['a tablet', 800, 'full', 1], ['a small tablet', 600, 'full', 0.75]] as const)
  test.describe(name, () => {
    test.use({ viewport: { width, height: 1100 }, hasTouch: true, isMobile: true })
    test(`has its page at ${scale} of its size, and keeps its layout`, async ({ app: { page } }) => {
      await expect(page.locator('html')).toHaveAttribute('data-form', form)
      await expect.poll(() => page.evaluate(() => [Math.round(visualViewport!.scale * 100) / 100, Math.round(innerWidth * visualViewport!.scale)])).toEqual([scale, width])
      await expect(page.locator('html')).toHaveAttribute('data-form', form)
    })
  })
test('with a mouse it is the full one, also in a small window', async ({ app: { page } }) => {
  await expect(page.locator('html')).toHaveAttribute('data-form', 'full')
  await expect(page.locator('.tfoot')).toHaveCount(0)
})
