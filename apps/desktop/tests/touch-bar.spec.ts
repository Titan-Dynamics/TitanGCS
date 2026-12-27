/** The Touch Bar of a MacBook Pro: what Electron is given for it, and what a touch does. The bar itself is not looked at. */
import type { ElectronApplication, Page } from '@playwright/test'
import { expect, test } from './app.ts'

test.skip(process.platform !== 'darwin', 'macOS alone has one')

// Electron's own names inside a TouchBar: what the system's touches call
interface Item { type: string; label?: string; selectedIndex?: number; segments?: { label: string }[]; child?: Bar; onInteraction?(details: object): void }
interface Bar { orderedItems: Item[] }
type Main = typeof globalThis & { bar?: Bar }

/** Keeps each bar the window is given from now on. */
const follow = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]!, set = win.setTouchBar.bind(win)
  win.setTouchBar = (bar) => {
    ;(globalThis as Main).bar = bar as unknown as Bar
    set(bar)
  }
})
const shown = (app: ElectronApplication) => app.evaluate(() => {
  const say = (i: Item): unknown => i.child ? { [i.label ?? '']: i.child.orderedItems.map(say) } : i.segments ? i.segments.map((s, n) => (n === i.selectedIndex ? `[${s.label}]` : s.label)).join(' ') : i.label
  return (globalThis as Main).bar?.orderedItems.filter((i) => i.type !== 'spacer').map(say)
})
/** Touches an item, by its place; of a popover, the one thing in it. */
const touch = (app: ElectronApplication, at: number, segment?: number) => app.evaluate((_e, [n, selectedIndex]) => {
  const item = (globalThis as Main).bar!.orderedItems.filter((i) => i.type !== 'spacer')[n!]!
  ;(item.child?.orderedItems[0] ?? item).onInteraction!({ selectedIndex, isSelected: true })
}, [at, segment] as const)
const sent = (page: Page, name: string) => page.evaluate((n) => (globalThis as unknown as { fakeSent: [string, unknown][] }).fakeSent.filter(([m]) => m === n).map(([, p]) => p), name)

test.describe('with a vehicle', () => {
  test.use({ query: 'fake=1' })
  test('the Touch Bar has the screens, the arming and the modes, and a touch asks what the top bar asks', async ({ started: { app, page } }) => {
    await page.locator('.pins button').first().waitFor()
    const modes = await page.locator('.pins button').allTextContents()
    await follow(app)
    await page.keyboard.press('F3')
    await expect.poll(async () => (await shown(app))?.[0]).toBe('FLY [PLAN] SETUP SITL HELP')
    await touch(app, 0, 0)
    await expect(page.getByRole('main', { name: 'FLY' })).toBeVisible()
    await expect.poll(async () => (await shown(app))?.[0]).toBe('[FLY] PLAN SETUP SITL HELP')

    const top = page.locator('.top')
    const armed = (await top.getByRole('button', { name: 'Armed', exact: true }).count()) > 0
    const now = await page.locator('.pins [aria-pressed=true]').textContent()
    expect((await shown(app))!.slice(1)).toEqual([{ [armed ? 'Armed' : 'Disarmed']: [armed ? 'Disarm' : 'Arm'] }, { [now!]: [modes.map((m) => (m === now ? `[${m}]` : m)).join(' ')] }])

    const other = modes.findIndex((m) => m !== now)
    await touch(app, 2, other)
    await expect(page.locator('.pins [aria-pressed=true]')).toHaveText(modes[other]!)
    expect(await sent(page, 'vehicle.setMode')).toMatchObject([{ mode: modes[other] }])
    await expect.poll(async () => Object.keys((await shown(app))![2] as object)).toEqual([modes[other]])

    if (armed) {
      await touch(app, 1)
      await expect(top.getByRole('button', { name: 'Disarmed', exact: true })).toBeVisible()
      await expect.poll(async () => Object.keys((await shown(app))![1] as object)).toEqual(['Disarmed'])
    }
    const before = (await sent(page, 'vehicle.arm')).length
    await touch(app, 1)
    const question = page.getByRole('alertdialog')
    await expect(question).toContainText('Arm Vehicle')
    // while it asks, the bar does nothing
    await touch(app, 0, 1)
    await touch(app, 2, modes.indexOf(now!))
    await page.waitForTimeout(300)
    await expect(page.getByRole('main', { name: 'FLY' })).toBeVisible()
    expect(await sent(page, 'vehicle.setMode')).toHaveLength(1)
    expect(await sent(page, 'vehicle.arm')).toHaveLength(before)
    await question.getByRole('button', { name: 'Arm', exact: true }).click()
    await expect(top.getByRole('button', { name: 'Armed', exact: true })).toBeVisible()
  })
})
test('without a vehicle the Touch Bar has the screens alone', async ({ started: { app, page } }) => {
  await follow(app)
  await page.keyboard.press('F3')
  await expect.poll(() => shown(app)).toEqual(['FLY [PLAN] SETUP SITL HELP'])
})
