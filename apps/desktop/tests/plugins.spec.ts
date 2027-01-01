import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, go, rail, shot, test as base } from './app.ts'

/** A plugin of two files, one that hangs, and one whose plugin.json is wrong, in the folder before the app starts. */
const test = base
/** One end of a WebSocket of the `ws` package, which the services have. */
interface Peer { on(e: 'message', cb: (data: Buffer, binary: boolean) => void): void; send(data: unknown): void }
function write(data: string, folder: string, files: Record<string, string>) {
  const at = join(data, 'TitanGCS', 'plugins', folder)
  mkdirSync(at, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(at, name), text)
}
/** `port`: of a server on this computer, which says hello by http and repeats what it is sent by WebSocket. */
const orbit = (port: number) => ({
  'plugin.json': JSON.stringify({ name: 'Orbit Helper', version: '2.1.0', repository: 'https://github.com/a-pilot/orbit-helper', author: 'A. Pilot', main: 'index.js', permissions: ['vehicle.send'] }),
  'words.js': 'export const title = "Orbit"\n',
  'index.js': `import { title } from './words.js'
let presses = 0
export default {
  loaded(host) {
    const tab = host.ui.addTab('orbit', title)
    const show = () => tab.set([
      { type: 'value', label: 'Presses', value: presses },
      { type: 'value', label: 'Altitude', value: typeof host.cs.alt },
      { type: 'value', label: 'Satellites', value: host.cs.satcount },
      { type: 'button', label: 'Press', onPress: () => { presses++; show() } },
      { type: 'button', label: 'Orbit Here', onPress: async () => { const a = await host.mavlink.command(34, [50]); host.ui.toast('Orbit', a.text) } },
    ])
    show()
    host.hud.onPaint((ctx, w) => { ctx.fillStyle = '#ff00ff'; ctx.fillRect(w / 2 - 20, 60, 40, 12) })
    host.hud.setIcon('vibe', { text: 'ORBIT', color: '#0f0' })
    host.map.set('centers', [{ id: 'c', at: { lat: host.cs.lat ?? 0, lng: host.cs.lng ?? 0 }, name: 'Center' }], { onSelect: (id) => host.log('SELECTED ' + id) })
    // online: the host's calls, and the worker's own fetch and WebSocket, which go the same way
    host.net.fetch('http://127.0.0.1:${port}/hello').then((a) => host.log('HOST FETCH ' + a.status + ' ' + a.text()), (e) => host.log('HOST FETCH FAILED ' + e))
    fetch('http://127.0.0.1:${port}/hello', { headers: { 'X-From': 'orbit' } }).then((r) => r.text()).then((t) => host.log('OWN FETCH ' + t), (e) => host.log('OWN FETCH FAILED ' + e))
    host.net.connect('ws://127.0.0.1:${port}/').then((s) => { s.onMessage((d) => host.log('HOST SOCKET ' + d)); return s.send('ping') }).catch((e) => host.log('HOST SOCKET FAILED ' + e))
    const ws = new WebSocket('ws://127.0.0.1:${port}/')
    ws.onopen = () => ws.send('pong')
    ws.onmessage = (e) => { host.log('OWN SOCKET ' + e.data); ws.close() }
    ws.onclose = (e) => host.log('OWN SOCKET CLOSED ' + e.code)
  },
}
`,
})
/** The smallest plugin there is. */
const SMALL = `export default { loaded(host) { host.ui.addTab('small', 'Small') } }`
const row = (page: Page, name: string) => page.getByRole('listitem', { name })
/** To a screen, with the manager's window shut: it lies over the page. */
const to = async (page: Page, screen: Parameters<typeof go>[1]) => {
  const manager = page.getByRole('dialog', { name: 'Plugin Manager' })
  if (await manager.isVisible()) await manager.getByRole('button', { name: 'Close' }).click()
  await go(page, screen)
}
test.use({ query: 'fake=1' })

test('Plugins: folder, permissions, tab, command, HUD, off again', async ({ started }) => {
  test.setTimeout(90_000)
  const { page, userData } = started
  // a server on this computer: a plugin asks any server, by http and by WebSocket
  const { WebSocketServer } = createRequire(join(import.meta.dirname, '../../../packages/services/package.json'))('ws') as { WebSocketServer: new (o: { server: Server }) => { on(e: 'connection', cb: (c: Peer) => void): void; close(): void } }
  const http = createServer((q, r) => { r.end(`hello ${q.headers['x-from'] ?? 'host'}`) }), sockets = new WebSocketServer({ server: http })
  sockets.on('connection', (c) => { c.on('message', (d, binary) => { c.send(binary ? d : `echo ${String(d)}`) }) })
  await new Promise<void>((done) => { http.listen(0, '127.0.0.1', done) })
  write(userData, 'orbit', orbit((http.address() as AddressInfo).port))
  write(userData, 'hangs', { 'plugin.json': '{"name":"Hangs"}', 'index.js': 'export default { loaded() { for (;;) ; } }' })
  // a plugin as one file: a zip of its folder
  const { zipSync, strToU8 } = createRequire(join(import.meta.dirname, '../../../packages/services/package.json'))('fflate') as { zipSync(files: Record<string, Uint8Array>): Uint8Array; strToU8(text: string): Uint8Array }
  mkdirSync(join(userData, 'TitanGCS', 'plugins'), { recursive: true })
  writeFileSync(join(userData, 'TitanGCS', 'plugins', 'zipped.zip'), zipSync({
    'zipped-main/plugin.json': strToU8('{"name":"Zipped","version":"1.2.3"}'),
    'zipped-main/index.js': strToU8('import { word } from "./lib/word.js"\nexport default { loaded(host) { host.log("ZIPPED " + word) } }'),
    'zipped-main/lib/word.js': strToU8('export const word = "runs"'),
  }))
  write(userData, 'wrong', { 'plugin.json': '{"name":"Wrong","permissions":["all"]}' })
  const said: string[] = []
  page.on('console', (m) => said.push(m.text()))
  await page.keyboard.press('ControlOrMeta+p')
  await expect(page.getByRole('list', { name: 'Plugins' })).toBeVisible()
  await expect(page.getByText('One plugin couldn’t be read')).toBeVisible()
  // nothing of someone else's runs before it was agreed to
  await expect(row(page, 'Orbit Helper')).toContainText('Off')
  await row(page, 'Orbit Helper').getByRole('checkbox').click({ force: true })
  await expect(page.getByText('Send commands, modes and messages to vehicles').last()).toBeVisible()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Orbit Helper')).toContainText('Running')
  await expect(row(page, 'Orbit Helper').getByRole('button', { name: 'Repository' })).toBeVisible()
  // the zip: listed by its plugin.json, and its files run as a folder's do
  await expect(row(page, 'Zipped')).toContainText('1.2.3')
  await row(page, 'Zipped').getByRole('checkbox').click({ force: true })
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Zipped')).toContainText('Running')
  await expect.poll(() => said.some((t) => t.includes('ZIPPED runs'))).toBe(true)
  await page.screenshot({ path: test.info().outputPath('manager.png') })

  // one that never answers: the app goes on, and it is stopped
  await row(page, 'Hangs').getByRole('checkbox').click({ force: true })
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Hangs')).toContainText('Stopped: hung', { timeout: 25_000 })
  await page.getByRole('button', { name: 'Errors' }).click()
  await expect(page.getByRole('dialog', { name: 'Errors' })).toContainText('did not answer')
  await page.getByRole('button', { name: 'OK' }).click()
  await to(page, 'FLY')

  await page.getByRole('tab', { name: 'Orbit', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: 'Orbit' })).toContainText('Altitudenumber')
  // it never changes, so it only comes with the vehicle's first values
  await expect(page.getByRole('tabpanel', { name: 'Orbit' })).toContainText('Satellites18')
  await page.getByRole('button', { name: 'Press', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: 'Orbit' })).toContainText('Presses1')
  await expect(page.locator('.pl-marker')).toContainText('Center')
  // pressing its object on the map tells the plugin which
  await page.locator('.pl-marker', { hasText: 'Center' }).click({ force: true })
  await expect.poll(() => said.some((t) => t.includes('SELECTED c'))).toBe(true)
  const pink = () => page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('canvas')!, d = window.devicePixelRatio
    const p = c.getContext('2d')?.getImageData((c.width / 2) | 0, 66 * d, 1, 1).data
    return p ? [p[0], p[1], p[2]] : []
  })
  await expect.poll(pink).toEqual([255, 0, 255])
  await page.screenshot({ path: test.info().outputPath('fly.png') })
  // a command from its tab, and the made-up vehicle's answer
  await page.getByRole('button', { name: 'Orbit Here', exact: true }).click()
  await expect(page.getByText('Sent to the fake').last()).toBeVisible()
  for (const line of ['HOST FETCH 200 hello host', 'OWN FETCH hello orbit', 'HOST SOCKET echo ping', 'OWN SOCKET echo pong', 'OWN SOCKET CLOSED 1000']) await expect.poll(() => said.some((t) => t.includes(line)), { message: line }).toBe(true)
  sockets.close()
  http.close()
  http.closeAllConnections()

  await page.keyboard.press('ControlOrMeta+p')
  await row(page, 'Orbit Helper').getByRole('checkbox').click({ force: true })
  await expect(row(page, 'Orbit Helper')).toContainText('Off')
  await to(page, 'FLY')
  await expect(page.getByRole('tab', { name: 'Orbit' })).toHaveCount(0)
})

test('HUD Items hides a part of the HUD; the plugins in the light theme, narrow', async ({ started }) => {
  const { page } = started
  const hud = page.locator('canvas').first()
  const zones = page.getByRole('button', { name: 'Vibration' })
  await expect(zones).toHaveCount(1)
  await hud.click({ button: 'right', position: { x: 150, y: 200 } })
  await page.getByRole('menuitem', { name: 'HUD Items' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Vibration' }).click()
  await expect(zones).toHaveCount(0)
  // light and narrow
  await (await rail(page)).getByRole('button', { name: 'Use the light theme' }).click()
  await page.setViewportSize({ width: 900, height: 640 })
  await page.keyboard.press('ControlOrMeta+p')
  // nothing runs on a new install: the example the app put into the folder waits to be turned on, as any plugin does
  await expect(row(page, 'Terrain Radar')).toContainText('Off')
  await page.screenshot({ path: test.info().outputPath('light.png') })
})

test('Terrain Radar, the example the app comes with: in a new install’s folder, its tab with the radar its own script draws, off again', async ({ started }) => {
  const { page } = started
  await page.keyboard.press('ControlOrMeta+p')
  // a plugin of the folder like any other: asked about before it runs
  await row(page, 'Terrain Radar').getByRole('checkbox').click({ force: true })
  await expect(page.getByText('Read the messages of every vehicle').last()).toBeVisible()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Terrain Radar')).toContainText('Running')
  await to(page, 'FLY')
  await page.getByRole('tab', { name: 'Terrain', exact: true }).click()
  const frame = page.frameLocator('iframe[title="Terrain"]')
  // the worker has the vehicle's place and asked for the ground ahead: clear of it, on it, or no data here
  await expect(frame.locator('#state')).toHaveText(/^(Clear|Terrain Ahead|No Data)$/)
  // the canvas is shown and drawn on by the plugin's own script for the page (page.js), from what the worker sends it
  await expect(frame.locator('#radar')).toBeVisible()
  await expect.poll(() => frame.locator('#radar').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v) => v !== 0))).toBe(true)
  await page.screenshot({ path: test.info().outputPath('terrain.png') })

  // another tab is the open one from here on
  await page.getByRole('tab', { name: 'Dashboard', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+p')
  await row(page, 'Terrain Radar').getByRole('checkbox').click({ force: true })
  await expect(row(page, 'Terrain Radar')).toContainText('Off')
  await to(page, 'FLY')
  await expect(page.getByRole('tab', { name: 'Terrain' })).toHaveCount(0)

  // on again while another tab is the open one: its page is made out of sight, and is there when the tab is opened
  await page.keyboard.press('ControlOrMeta+p')
  await row(page, 'Terrain Radar').getByRole('checkbox').click({ force: true })
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row(page, 'Terrain Radar')).toContainText('Running')
  await to(page, 'FLY')
  await page.getByRole('tab', { name: 'Terrain', exact: true }).click()
  await expect(frame.locator('#state')).toHaveText(/^(Clear|Terrain Ahead|No Data)$/)
})

test.describe('the LRH Dashboard', () => {
  test.use({ settings: { CoT_share: 'False' } })
  /** a made-up aircraft with 200 Wh */
  const PPS = ['Airspeed (m/s),Range (km),Endurance (h),Total Drag (N),Efficiency (Wh/km),Power (W),,AUW,Stall Speed,Cruise Speed,Prop,Motor',
    ...[95, 85, 81, 80, 84, 93, 108, 130, 160].map((w, i) => [10 + i * 2, (200 / w) * (10 + i * 2) * 3.6, 200 / w, 3, w / (10 + i * 2) / 3.6, w].join(',') + (i === 0 ? ',,3.9,9,16,13x8,2820' : ''))].join('\n')
  test('is live, and shows a PPS export, which is there again with its settings after a start', async ({ started, relaunch }) => {
    test.setTimeout(90_000)
    const { page, userData } = started, lrh = page.frameLocator('iframe[title="LRH"]')
    await page.keyboard.press('ControlOrMeta+p')
    await row(page, 'LRH Dashboard').getByRole('checkbox').click({ force: true })
    await expect(page.getByText('Read and write the missions of vehicles').last()).toBeVisible()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(row(page, 'LRH Dashboard')).toContainText('Running')
    await to(page, 'LRH')
    await expect(lrh.locator('[data-stat="Battery"]')).toHaveText(/\d+%/)
    await expect(lrh.getByRole('figure')).toHaveCount(8)
    // the lines go on by themselves
    const line = lrh.locator('.chart polyline').first(), was = await line.getAttribute('points')
    await expect.poll(() => line.getAttribute('points')).not.toBe(was)
    await page.waitForTimeout(3000)
    await shot(page, 'lrh-live')

    const file = join(userData, 'made-up.csv')
    writeFileSync(file, PPS)
    await lrh.getByLabel('Load PPS').setInputFiles(file)
    await expect(lrh.getByText('PPS: made-up.csv · 200 Wh · 10 to 26 m/s')).toBeVisible()
    await lrh.getByRole('tab', { name: 'Bingo' }).click()
    // the vehicle's own, which the plugin asked it for
    await expect(lrh.getByText(/^Vehicle mission · /)).toBeVisible()
    await expect(lrh.locator('tbody tr').last()).toContainText('RTL')
    await shot(page, 'lrh-bingo')
    await lrh.getByRole('spinbutton', { name: 'Margin' }).fill('0')
    await lrh.getByRole('spinbutton', { name: 'Margin' }).press('Tab')
    await expect(lrh.getByText('MO MODE', { exact: true })).toBeVisible()
    await lrh.getByRole('tab', { name: 'PPS' }).click()
    await expect(lrh.getByText('Power vs Airspeed')).toBeVisible()
    await shot(page, 'lrh-pps')

    const again = (await relaunch()).page, back = again.frameLocator('iframe[title="LRH"]')
    await again.getByRole('main', { name: 'FLY' }).waitFor()
    await go(again, 'LRH')
    await expect(back.getByText('PPS: made-up.csv · 200 Wh · 10 to 26 m/s')).toBeVisible()
    await expect(back.locator('#logo')).toHaveClass('mo')
    await back.getByRole('button', { name: 'Clear PPS' }).click()
    await expect(back.getByText(/^No PPS export loaded/)).toBeVisible()
  })
})

test('How to install plugins, in the manager, opens the guide in Help', async ({ started }) => {
  const { page } = started
  await page.keyboard.press('ControlOrMeta+p')
  await page.getByRole('button', { name: 'How to install plugins' }).click()
  await expect(page.getByRole('dialog', { name: 'Help', exact: true })).toBeVisible()
  await expect(page.locator('.help-link[aria-current]')).toContainText('Plugins')
})

test('the manager in a window of its own shows the main window’s plugins, and turns them on there', async ({ started }) => {
  const { app, page, userData } = started
  write(userData, 'small', { 'plugin.json': JSON.stringify({ name: 'Small', version: '1.0.0', main: 'index.js', permissions: ['vehicle.read'] }), 'index.js': SMALL })
  await page.keyboard.press('ControlOrMeta+p')
  const opened = app.waitForEvent('window')
  await page.getByRole('dialog', { name: 'Plugin Manager' }).getByRole('button', { name: 'Pop Out' }).click()
  const own = await opened
  const example = own.getByRole('listitem', { name: 'Small' })
  await expect(example).toContainText('Off')
  await example.getByRole('checkbox').click({ force: true })
  await own.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(example).toContainText('Running')
  // it runs in the main window, whose settings say so
  await to(page, 'SETTINGS')
  await expect(page.locator('.card').filter({ hasText: 'Plugin Manager' })).toContainText(/Running\s*1/)
})

test.describe('the microphone', () => {
  // Chromium's made-up microphone: nothing of this computer's is opened, and the system asks nothing
  test.use({ args: ['--use-fake-device-for-media-stream'], provokes: /Permissions policy violation: microphone/ })
  // the page without the permission is refused, and the browser says so
  test('a plugin with the permission records, and gets what was heard at 16 kHz', async ({ started }) => {
    const { page, userData } = started
    write(userData, 'ears', {
      'plugin.json': JSON.stringify({ name: 'Ears', version: '1.0.0', main: 'index.js', permissions: ['microphone'] }),
      'index.js': `export default { loaded(host) {
  const tab = host.ui.addTab('ears', 'Ears')
  const show = (heard) => tab.set([{ type: 'value', label: 'Heard', value: heard }, { type: 'button', label: 'Listen', onPress: async () => {
    try {
      const r = await host.audio.record()
      await new Promise((done) => setTimeout(done, 1000))
      const samples = await r.stop()
      show(samples instanceof Float32Array && samples.length > 8000 && samples.length < 32000 ? 'a second' : 'wrong: ' + samples.length)
    } catch (e) { show(e.message) }
  } }])
  show('nothing')
} }`,
    })
    await page.keyboard.press('ControlOrMeta+p')
    const row = page.getByRole('listitem', { name: 'Ears' })
    await row.getByRole('checkbox').click({ force: true })
    await expect(page.getByText('Record from the microphone').last()).toBeVisible()
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(row).toContainText('Running')
    await to(page, 'FLY')
    await page.getByRole('tab', { name: 'Ears', exact: true }).click()
    await page.getByRole('button', { name: 'Listen' }).click()
    await expect(page.getByRole('tabpanel', { name: 'Ears' })).toContainText('Hearda second')
  })
  test('a plugin’s page has the microphone itself with the permission, and not without it', async ({ started }) => {
    const { page, userData } = started
    const files = (permissions: string[]) => ({
      'plugin.json': JSON.stringify({ name: permissions.length ? 'Hears' : 'Deaf', version: '1.0.0', main: 'index.js', permissions }),
      'index.js': `export default { loaded(host) { host.ui.addTab('${permissions.length ? 'hears' : 'deaf'}', '${permissions.length ? 'Hears' : 'Deaf'}').page('<button id="go">Go</button><p id="out"></p>', '', 'page.js') } }`,
      'page.js': `document.getElementById('go').onclick = async () => {
  const out = document.getElementById('out')
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); out.textContent = 'tracks ' + s.getAudioTracks().length; for (const t of s.getTracks()) t.stop() } catch (e) { out.textContent = 'refused ' + e.name }
}`,
    })
    write(userData, 'hears', files(['microphone']))
    write(userData, 'deaf', files([]))
    // one at a time: the tabs of two would not both fit beside the app's own
    for (const [name, said] of [['Hears', 'tracks 1'], ['Deaf', 'refused NotAllowedError']] as const) {
      await page.keyboard.press('ControlOrMeta+p')
      const row = page.getByRole('listitem', { name })
      await row.getByRole('checkbox').click({ force: true })
      await page.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(row).toContainText('Running')
      await to(page, 'FLY')
      await page.getByRole('tab', { name, exact: true }).click()
      const frame = page.frameLocator(`iframe[title="${name}"]`)
      await frame.locator('#go').click()
      await expect(frame.locator('#out')).toHaveText(said)
      // out of the plugin's page, whose keys are its own
      await page.getByRole('tab', { name: 'Dashboard', exact: true }).click()
      await page.keyboard.press('ControlOrMeta+p')
      await row.getByRole('checkbox').click({ force: true })
      await expect(row).toContainText('Off')
    }
  })
})

test('a plugin’s page runs the plugin’s own script, which talks with its worker and is told of a pointer let go over the app', async ({ started }) => {
  const { page, userData } = started
  write(userData, 'scripted', {
    'plugin.json': JSON.stringify({ name: 'Scripted', version: '1.0.0', main: 'index.js' }),
    'words.js': 'export const word = "held"\n',
    'index.js': `export default { loaded(host) {
  const tab = host.ui.addTab('scripted', 'Scripted')
  tab.page('<button id="talk">Talk</button><p id="told"></p><p id="from"></p>', '', 'page.js')
  tab.onMessage((m) => { tab.send({ back: m.said.toUpperCase() }) })
  tab.send({ back: 'early' })
} }`,
    'page.js': `import { word } from './words.js'
const told = [], show = () => { document.getElementById('told').textContent = told.join(' ') }
const talk = document.getElementById('talk')
talk.addEventListener('pointerdown', () => { told.push(word); show(); plugin.send({ said: word }) })
for (const type of ['pointerup', 'pointercancel']) talk.addEventListener(type, () => { told.push(type); show() })
plugin.onMessage((m) => { document.getElementById('from').textContent += m.back + ' ' })
// nothing of the app is in its reach, and it has storage of its own
try { told.push(String(parent.document)) } catch { told.push('apart') }
localStorage.setItem('mine', '1')
told.push(location.origin.startsWith('app://plugin-') && localStorage.length === 1 ? 'own' : 'not own: ' + location.origin)
show()
`,
  })
  await page.keyboard.press('ControlOrMeta+p')
  const row = page.getByRole('listitem', { name: 'Scripted' })
  await row.getByRole('checkbox').click({ force: true })
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(row).toContainText('Running')
  await to(page, 'FLY')
  await page.getByRole('tab', { name: 'Scripted', exact: true }).click()
  const frame = page.frameLocator('iframe[title="Scripted"]')
  await expect(frame.locator('#told')).toHaveText('apart own')
  await frame.getByRole('button', { name: 'Talk' }).hover()
  await page.mouse.down()
  await expect(frame.locator('#told')).toHaveText('apart own held')
  await expect(frame.locator('#from')).toContainText('HELD')
  await page.mouse.move(300, 300)
  await page.mouse.up()
  await expect(frame.locator('#told')).toHaveText(/^apart own held pointer(up|cancel)$/)
})
