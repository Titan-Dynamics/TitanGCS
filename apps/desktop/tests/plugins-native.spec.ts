import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from './app.ts'

/**
 * A plugin with a native part: a program of its own, which the app starts in a process of its own. Here it is a vehicle
 * on a UDP port of this computer (it answers whoever sends to it with heartbeats), which the plugin offers the app.
 */
const NATIVE = `
const dgram = require('node:dgram'), fs = require('node:fs'), path = require('node:path')
const crc = (bytes, extra) => { let c = 0xffff; for (const b of [...bytes, extra]) { let t = (b ^ c) & 255; t = (t ^ (t << 4)) & 255; c = ((c >> 8) ^ (t << 8) ^ (t << 3) ^ (t >> 4)) & 0xffff } return c }
let seq = 0
const heartbeat = () => { const body = [9, seq++ & 255, 1, 1, 0, 0, 0, 0, 0, 2, 3, 81, 4, 3], c = crc(body, 50); return Buffer.from([0xfe, ...body, c & 255, c >> 8]) }
const sock = dgram.createSocket('udp4')
let peer, beat
sock.on('message', (_, from) => { peer = from })
sock.bind(0, '127.0.0.1', () => {
  fs.writeFileSync(path.join(plugin.dataDir, 'started.txt'), plugin.id)
  plugin.send({ port: sock.address().port })
  beat = setInterval(() => { if (peer) sock.send(heartbeat(), peer.port, peer.address) }, 200)
})
plugin.onMessage((m) => { if (m.echo) plugin.send({ echoed: m.echo, pid: process.pid, electron: !!process.versions.electron }) })
plugin.onStop(() => { clearInterval(beat); sock.close(); fs.writeFileSync(path.join(plugin.dataDir, 'stopped.txt'), 'asked') })
`
const WORKER = `export default {
  loaded(host) {
    host.native.onMessage(async (m) => {
      if (m.port) {
        host.log('NATIVE PORT ' + (m.port > 0))
        await host.native.send({ echo: 'over' })
        const offer = await host.link.offer({ name: 'Native Vehicle', url: 'udp://127.0.0.1:' + m.port, getParams: false })
        host.log('OFFER ' + offer.connected)
      }
      if (m.echoed) host.log('NATIVE SAID ' + m.echoed + ' ' + m.electron)
    })
  },
}`
const row = (page: Page, name: string) => page.getByRole('listitem', { name })
// the app's own link process: the vehicle is a real one to it
test.use({ query: '' })

test('Plugins: a native part runs, talks with the plugin, and its vehicle is connected', async ({ started }) => {
  test.setTimeout(90_000)
  const { page, userData } = started
  const at = join(userData, 'TitanGCS', 'plugins', 'native-vehicle'), data = join(userData, 'TitanGCS', 'plugins-data', 'native-vehicle')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, 'plugin.json'), JSON.stringify({ name: 'Native Vehicle', version: '1.0.0', main: 'index.js', native: 'native.cjs', api: 3, permissions: ['native', 'connect'] }))
  writeFileSync(join(at, 'index.js'), WORKER)
  writeFileSync(join(at, 'native.cjs'), NATIVE)
  const said: string[] = []
  page.on('console', (m) => said.push(m.text()))
  await page.keyboard.press('ControlOrMeta+p')
  await expect(row(page, 'Native Vehicle')).toContainText('Off')
  // nothing of it has run
  expect(existsSync(join(data, 'started.txt'))).toBe(false)
  await row(page, 'Native Vehicle').getByRole('checkbox').click({ force: true })
  // what it asks for is said in full before it runs
  await expect(page.getByText('Run a program of its own with full access to this computer').last()).toBeVisible()
  await expect(page.getByText('can do anything you can do on this computer')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('consent.png') })
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Native Vehicle')).toContainText('Running')
  // its program runs, with a folder of its own, and the two talk both ways
  await expect.poll(() => existsSync(join(data, 'started.txt'))).toBe(true)
  expect(readFileSync(join(data, 'started.txt'), 'utf8')).toBe('native-vehicle')
  for (const line of ['NATIVE PORT true', 'NATIVE SAID over true', 'OFFER true']) await expect.poll(() => said.some((t) => t.includes(line)), { message: line, timeout: 30_000 }).toBe(true)
  // the vehicle it offered is the app's vehicle, as a simulator's is
  await page.getByRole('dialog', { name: 'Plugin Manager' }).getByRole('button', { name: 'Close' }).click()
  await expect.poll(() => page.evaluate(() => document.body.innerText.includes('Native Vehicle') || document.querySelector('[data-link-state="open"]') !== null), { timeout: 20_000 }).toBe(true)
  await page.screenshot({ path: test.info().outputPath('connected.png') })
  // a link to it that the person closed is opened again from the endpoints
  const links = page.locator('.lcard:not(.leaving)'), again = page.getByRole('button', { name: 'Connect to Native Vehicle' })
  await page.locator('.top .chip.conn').click()
  await expect(again).toHaveCount(0)
  await links.getByRole('button', { name: 'Disconnect' }).click()
  await expect(links).toHaveCount(0)
  await again.click()
  await expect(links.getByRole('button', { name: 'Disconnect' })).toBeVisible({ timeout: 15_000 })
  await expect(again).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('reconnected.png') })
  await page.getByRole('complementary', { name: 'Connection' }).getByRole('button', { name: 'Close' }).click()
  // off: its program is asked to end, and does; the vehicle goes with it
  await page.keyboard.press('ControlOrMeta+p')
  await row(page, 'Native Vehicle').getByRole('checkbox').click({ force: true })
  await expect(row(page, 'Native Vehicle')).toContainText('Off')
  await expect.poll(() => existsSync(join(data, 'stopped.txt')), { timeout: 10_000 }).toBe(true)
})
