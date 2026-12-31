/** How the interface moves (packages/ui/src/theme/motion.ts): nothing waits for a movement, nothing is left behind, and none of it with reduced motion. */
import type { Page } from '@playwright/test'
import { expect, go, look, rail, resize, test } from './app.ts'

test.use({ query: 'fake=1' })
/** what moves and ends by itself, as "class::pseudo" */
const moving = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity && a.playState === 'running').map((a) => {
  const e = a.effect as KeyframeEffect
  return `${(e.target as Element).getAttribute('class')}${e.pseudoElement ?? ''}`
}))
/** Runs it in the page, and gives what moves right after: the next call from here could be too late to see it. */
const after = (page: Page, press: string) => page.evaluate((s) => {
  (document.querySelector(s) as HTMLElement).click()
  return new Promise<string[]>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(document.getAnimations().map((a) => {
    const e = a.effect as KeyframeEffect
    return `${(e.target as Element).getAttribute('class')}${e.pseudoElement ?? ''}`
  })))))
}, press)

test.describe('where the page makes room for the Connection panel', () => {
  test.use({ settings: { ui_theme_id: 'aviator' } })
  test('what is closed is gone at once, and its picture after it', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    await page.locator('.conn').click()
    const panel = page.getByRole('complementary', { name: 'Connection' })
    await page.getByRole('button', { name: 'Options', exact: true }).click()
    const options = page.getByRole('dialog', { name: 'Connection Options' })
    await options.getByRole('checkbox', { name: /Listen only/ }).waitFor()
    const left = await page.evaluate(() => {
      const dialog = document.querySelector<HTMLElement>('dialog[open]')!
      const box = dialog.getBoundingClientRect(), was = dialog.offsetWidth
      dialog.querySelector<HTMLElement>('[aria-label=Close]')!.click()
      return new Promise<object>((done) => setTimeout(() => {
        const picture = document.querySelector<HTMLElement>('.leaving')
        const under = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        done({ dialogs: document.querySelectorAll('dialog').length, picture: picture?.offsetWidth, was, names: picture?.querySelectorAll('[id], [name]').length, hidden: picture?.ariaHidden, inTheWay: !!under?.closest('.leaving') })
      }))
    })
    expect(left).toEqual({ dialogs: 0, picture: 660, was: 660, names: 0, hidden: 'true', inTheWay: false })
    await expect(options).toHaveCount(0)
    await expect(page.locator('.leaving')).toHaveCount(0)

    // the page has the panel's room back before its picture is out of sight
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(panel).toHaveCount(0)
    // opened and closed faster than either movement
    for (let i = 0; i < 7; i++) await page.evaluate(() => document.querySelector<HTMLElement>('.conn')!.click())
    await expect(panel).toBeVisible()
    await expect(page.locator('.leaving')).toHaveCount(0)
    await expect.poll(() => moving(page)).toEqual([])
    const edge = await panel.boundingBox()
    expect(Math.round(edge!.x + edge!.width)).toBe(1434)
    // and the page ends where it starts
    expect(await page.evaluate(() => Math.round(document.querySelector('.conn-panel')!.getBoundingClientRect().left - document.querySelector('.screen')!.getBoundingClientRect().right))).toBe(0)
  })
})

test('a page arrives and the mark goes with it; one that comes back with its screen is simply there', async ({ started: { page } }) => {
  await resize(page, 1440, 900)
  await page.locator('.tabs').first().waitFor()
  const tab = await after(page, '.tabs [data-index="1"]')
  expect(tab).toContain('page')
  expect(tab).toContain('tab on::after')
  await expect.poll(() => moving(page)).toEqual([])
  const setup = await after(page, '.rail>.rl:nth-of-type(3)')
  expect(setup).toContain('screen')
  expect(setup).toContain('rl::before')
  expect(setup.filter((m) => m === 'scroll')).toEqual([])
  await expect.poll(() => moving(page)).toEqual([])
  const back = await after(page, '.rail>.rl:nth-of-type(1)')
  expect(back).toContain('screen')
  expect(back).not.toContain('page')
})

test('a section folds, and what was in it goes', async ({ started: { page } }) => {
  await resize(page, 1440, 900)
  await go(page, 'SETUP')
  const list = page.getByRole('navigation', { name: 'Setup pages' }), section = list.getByRole('button', { name: 'Optional', exact: true }), row = list.getByRole('button', { name: 'Airspeed', exact: true })
  await expect(row).toHaveCount(0)
  await section.click()
  await expect(row).toBeVisible()
  await section.click()
  await expect(row).toHaveCount(0)
  // pressed again while it is closing, it stays open
  await section.click()
  await expect.poll(() => moving(page)).toEqual([])
  await page.evaluate(() => {
    const b = [...document.querySelectorAll<HTMLElement>('.paged .tr.h')].find((e) => e.textContent === 'Optional')!
    b.click()
    return new Promise((done) => setTimeout(() => { b.click(); setTimeout(done, 400) }, 60))
  })
  await expect(row).toBeVisible()
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.fold-box')].map((f) => f.style.overflow))).not.toContain('clip')
})

test('a press at the very edge of a button counts, though the button gives', async ({ started: { page } }) => {
  await resize(page, 1440, 900)
  const conn = page.locator('.conn'), panel = page.getByRole('complementary', { name: 'Connection' })
  const box = (await conn.boundingBox())!
  for (const [x, y] of [[box.x + 1, box.y + box.height / 2], [box.x + box.width - 1, box.y + box.height / 2], [box.x + box.width / 2, box.y + 1], [box.x + box.width / 2, box.y + box.height - 1]] as const) {
    const open = await panel.count()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForTimeout(150)
    await page.mouse.up()
    await expect(panel).toHaveCount(open ? 0 : 1)
  }
})

test.describe('where screens give way to each other', () => {
  test.use({ settings: { Interface_PageTransitions: 'slide' } })
  test('each press on the list of screens counts, though the last one still moves', async ({ started: { page } }) => {
    await resize(page, 1440, 900)
    await page.getByRole('button', { name: 'Show the screens' }).waitFor() // the vehicle is there
    const bar = await rail(page)
    await expect.poll(() => moving(page)).toEqual([])
    const at: { name: string; x: number; y: number }[] = []
    for (const name of ['PLAN', 'SETUP', 'SETTINGS', 'FLY', 'SETUP', 'PLAN', 'SETTINGS', 'FLY']) {
      const b = (await bar.getByRole('button', { name, exact: true }).boundingBox())!
      at.push({ name, x: b.x + b.width / 2, y: b.y + b.height / 2 })
    }
    let moved = 0
    for (const { name, x, y } of at) {
      if (await page.evaluate(() => document.documentElement.dataset['turn'] !== undefined)) moved++
      await page.mouse.click(x, y)
      expect(await bar.locator('[aria-current]').textContent(), name).toBe(name)
    }
    expect(moved).toBeGreaterThan(3)
  })
})

test('the theme changes whether or not it can be shown', async ({ started: { page } }) => {
  await resize(page, 1440, 900)
  const html = page.locator('html')
  await look(page, 'light')
  await expect(html).toHaveAttribute('data-theme', 'light')
  // again before the first has spread
  await look(page, 'dark')
  await look(page, 'light')
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect.poll(() => moving(page)).toEqual([])
})

test('what comes and goes in the Connection panel fades, the rest slides, and nothing is left behind', async ({ started: { page } }) => {
  await page.locator('.conn').click()
  const panel = page.getByRole('complementary', { name: 'Connection' }), card = panel.getByRole('region', { name: 'New TCP link' })
  await panel.getByRole('button', { name: 'Add link' }).waitFor()
  await expect.poll(() => moving(page)).toEqual([])
  await panel.getByRole('button', { name: 'Add link' }).click()
  await page.getByRole('menuitem', { name: /^TCP/ }).waitFor()
  const seen = (press: string) => page.evaluate((s) => {
    const list = document.querySelector('.conn-panel>.list')!
    ;[...document.querySelectorAll<HTMLElement>(s)].at(-1)!.click()
    return new Promise<{ moves: string[]; left: number }>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done({
      moves: list.getAnimations({ subtree: true }).flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k)).filter((k) => k === 'opacity' || k === 'translate').map((k) => `${((a.effect as KeyframeEffect).target as Element).classList.contains('leaving') ? 'left' : (a.effect as KeyframeEffect).target!.className.split(' ').at(-1)} ${k}`)),
      left: list.querySelectorAll('.leaving').length,
    }))))
  }, press)
  await page.getByRole('menuitem', { name: /^TCP/ }).evaluate((el) => { el.dataset['press'] = '' })
  const came = await seen('[data-press]')
  expect(came.moves).toEqual(expect.arrayContaining(['newlink opacity', 'addlink translate']))
  await expect(card).toBeVisible()
  await expect.poll(() => moving(page)).toEqual([])
  const went = await seen('.newlink [aria-label="Remove"]')
  expect(went.left).toBe(1)
  expect(went.moves).toEqual(expect.arrayContaining(['left opacity', 'addlink translate']))
  // a press goes to what is there now
  await expect(card).toHaveCount(0)
  await expect(panel.locator('.leaving')).toHaveCount(0)
  await expect.poll(() => moving(page)).toEqual([])
})

test('with reduced motion everything is there at once', async ({ started: { page } }) => {
  await resize(page, 1440, 900)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.conn').click()
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  expect(await page.evaluate(() => {
    document.querySelector<HTMLElement>('dialog [aria-label=Close]')!.click()
    return new Promise((done) => setTimeout(() => done(document.querySelectorAll('.leaving').length)))
  })).toBe(0)
  // those of CSS are there with no time to take
  const took = (press: string) => page.evaluate((s) => {
    (document.querySelector(s) as HTMLElement).click()
    return new Promise<number>((done) => requestAnimationFrame(() => done(Math.max(0, ...document.getAnimations().map((a) => a.effect?.getComputedTiming()).filter((t) => t?.iterations !== Infinity).map((t) => Number(t?.duration))))))
  }, press)
  for (const press of ['.tabs [data-index="1"]', '.rail>.rl:nth-of-type(3)', '.paged .tr.h[aria-expanded]']) {
    // the screens' bar is out of sight with a vehicle there, and pressed all the same
    await page.locator(press).first().waitFor({ state: 'attached' })
    expect(await took(press), press).toBe(0)
  }
})
