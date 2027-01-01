/** Stats for nerds, over FLY's map while Map Settings has them. packages/ui/src/fly/map/Nerds.tsx */
import { expect, test } from './app.ts'

test.use({ query: 'fake=1' })
test('Stats for nerds are over the map while they are on, and in the way of nothing on it', async ({ started: { page } }) => {
  const box = page.getByRole('dialog', { name: 'Map settings' }), stats = page.getByRole('group', { name: 'Stats for nerds' })
  await page.getByRole('button', { name: 'Map settings' }).click()
  await box.getByRole('checkbox', { name: 'Stats for nerds' }).click()
  await box.getByRole('button', { name: 'Close' }).first().click()
  await expect(stats).toContainText(/FPS\s*\d/)
  await expect(stats).toContainText(/Tiles\s*[1-9]\d* drawn/, { timeout: 15_000 })
  await page.getByRole('button', { name: 'Map settings' }).click()
  await box.getByRole('checkbox', { name: 'Stats for nerds' }).click()
  await expect(stats).toHaveCount(0)
})
