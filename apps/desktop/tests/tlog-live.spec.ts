/** Telemetry logs and a vehicle that is connected: none is played meanwhile, and one that plays closes. */
import { createSocket } from 'node:dgram'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tlogRecord } from '@tgcs/core/link/tlog.ts'
import { encodeV2 } from '@tgcs/core/mavlink/index.ts'
import { addLink, closedPort, expect, shot, test } from './app.ts'

test.use({ query: '' })

test('a log closes as a vehicle connects, and none can be played until it is disconnected', async ({ started: { app, page, userData } }) => {
  test.setTimeout(90_000)
  // a quadcopter, a minute long
  const file = join(userData, 'quad.tlog')
  const start = Date.parse('2026-12-01T00:00:00Z')
  const records: Uint8Array[] = []
  for (let i = 0; i < 120; i++) {
    records.push(tlogRecord(encodeV2('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1, seq: i & 255 }), start + i * 500))
  }
  await writeFile(file, Buffer.concat(records))
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p] }) }, file)

  await page.getByRole('tab', { name: 'Logs', exact: true }).click()
  await page.getByRole('radio', { name: 'Telemetry Logs' }).or(page.getByRole('button', { name: 'Telemetry Logs' })).first().click()
  const load = page.getByRole('button', { name: 'Load Log' }), why = page.getByText('Not available while connected to a vehicle')
  await load.click()
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expect(why).toHaveCount(0)

  // a plane, live
  const port = await closedPort()
  const s = createSocket('udp4')
  await new Promise<void>((done) => s.bind(0, '127.0.0.1', done))
  let seq = 0
  const timer = setInterval(() => {
    s.send(Buffer.from(encodeV2('HEARTBEAT', { type: 1, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 }, { sysid: 1, compid: 1, seq: seq++ & 255 })), port, '127.0.0.1', () => undefined)
  }, 250)
  try {
    const panel = page.getByRole('complementary', { name: 'Connection' })
    await page.locator('.top .chip.conn').click()
    // a log is no connection
    await expect(panel).toBeVisible()
    await expect(panel.locator('.vcard')).toHaveCount(0)
    await page.getByRole('button', { name: 'Options', exact: true }).click()
    await page.getByRole('checkbox', { name: 'Get the parameters when connecting' }).click()
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await addLink(page, 'UDP', port)
    await expect(panel.locator('.vcard').filter({ hasText: 'Fixed wing' })).toBeVisible({ timeout: 20_000 })
    await expect(panel.locator('.vcard')).toHaveCount(1)
    await expect(why).toBeVisible()
    // out of reach of the mouse, the keys and a screen reader
    await expect(load).toHaveCount(0)
    await shot(page, 'tlog-connected')

    await panel.getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(why).toHaveCount(0)
    await load.click()
    const pause = page.getByRole('button', { name: 'Pause', exact: true })
    await expect(pause).toBeVisible()
    await page.locator('.tlogs').getByRole('button', { name: 'Close', exact: true }).click()
    await expect(pause).toHaveCount(0)
  } finally {
    clearInterval(timer)
    s.close()
  }
})
