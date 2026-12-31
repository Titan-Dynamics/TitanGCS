/** The package itself, as scripts/package.ts starts it: what works from the source and not from an installed app would show here. */
import { expect, go, test } from './app.ts'

test.skip(!process.env['TGCS_APP'], 'for a packaged app: node scripts/package.ts')
// CI's computers have no graphics card: there the processor draws, which Chromium takes only when told to
test.use({ query: '', args: ['--ignore-gpu-blocklist'] })

test('runs from its package, with its native parts and its files', async ({ started: { app, page } }) => {
  const about = await app.evaluate(({ app: a }) => ({ packaged: a.isPackaged, path: a.getAppPath(), name: a.getName(), version: a.getVersion() }))
  expect(about).toMatchObject({ packaged: true, name: 'TitanGCS' })
  expect(about.path).toMatch(/app\.asar$/)
  // both processes beside it are up
  await expect.poll(() => app.evaluate(() => {
    const { link, services } = (globalThis as unknown as { tgcsHosts: Record<string, { running: boolean }> }).tgcsHosts
    return [link!.running, services!.running]
  })).toEqual([true, true])
  // the maps need WebGL 2, and it a driver that has enough
  const driver = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    return gl && String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))
  })
  console.log('Drawn by', driver)
  expect(driver).not.toBeNull()
  // the serial ports come from a native part
  await page.locator('.top .chip.conn').click()
  await expect(page.getByRole('button', { name: 'Add link' })).toBeVisible()
  await expect(page.locator('aside, [role=complementary]').getByText(/Cannot find|native|was not found/i)).toHaveCount(0)
  await go(page, 'SITL')
  await expect(page.getByText(/error/i)).toHaveCount(0)
})
