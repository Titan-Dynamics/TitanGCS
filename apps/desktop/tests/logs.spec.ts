/** The log screens on real log files: a short flight that ArduPilot's simulator made (testdata/logs). */
import { once } from 'node:events'
import { copyFile, mkdir, readdir, readFile, stat, utimes, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { sshServer } from '../../../packages/services/test/ssh-server.ts'
import { call, expect, framesPerSecond, go, resize, shot, SMOKE, SMOOTH, test } from './app.ts'

const FLIGHT = join(import.meta.dirname, '../../../testdata/logs/copter-flight.bin')
export async function choose(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [f] })) as never
  }, path)
}
async function openTool(page: Page, name: string) {
  await go(page, 'TOOLS')
  const tools = page.getByRole('dialog', { name: 'Tools' })
  await tools.locator('.row, .kv, .tool, [role=listitem]').filter({ hasText: name }).first().getByRole('button').click()
  await tools.getByRole('button', { name: 'Close' }).click()
  return page.getByRole('dialog', { name })
}

test('Log Browse graphs fields, shows the map, the table and the parameters, and remembers the graph', async ({ started: { app, page, userData } }) => {
  await mkdir(join(userData, 'l'), { recursive: true })
  const path = join(userData, 'l', 'flight.bin')
  await copyFile(FLIGHT, path)
  await choose(app, path)
  const w = await openTool(page, 'Review Log [Legacy]')
  await w.getByRole('button', { name: 'Load A Log' }).click()
  await expect(w.getByText('ArduCopter V')).toBeVisible({ timeout: 20_000 })

  const tree = w.getByRole('tree', { name: 'Messages and fields' })
  await w.getByRole('textbox', { name: 'Search messages and fields' }).fill('CTUN.Alt')
  await tree.getByRole('treeitem', { name: 'CTUN.Alt', exact: true }).click()
  await expect(w.getByRole('img', { name: 'Graph of CTUN.Alt' })).toBeVisible()
  // the other button is the right axis
  await w.getByRole('textbox', { name: 'Search messages and fields' }).fill('ATT.Roll')
  await tree.getByRole('treeitem', { name: 'ATT.Roll', exact: true }).click({ button: 'right' })
  await expect(w.getByRole('button', { name: 'Axis of ATT.Roll' })).toHaveText('right')
  // scaled, by its menu
  await tree.getByRole('treeitem', { name: 'ATT.Roll', exact: true }).dblclick()
  await page.getByRole('dialog', { name: /Apply scaler/ }).getByRole('textbox').fill('x2 +5')
  await page.getByRole('dialog', { name: /Apply scaler/ }).getByRole('button', { name: 'OK' }).click()
  await expect(w.getByRole('button', { name: 'ATT.Roll x2 +5', exact: true })).toBeVisible()
  await expect(w.getByRole('button', { name: 'Axis of ATT.Roll x2 +5' })).toHaveText('right')
  // an expression, and one that isn't
  await w.getByRole('textbox', { name: 'Expression' }).fill('sqrt(ATT.Pitch**2')
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog', { name: /can’t be graphed/ }).getByRole('button', { name: 'OK' }).click()
  await w.getByRole('textbox', { name: 'Expression' }).fill('sqrt(ATT.Pitch**2)')
  await page.keyboard.press('Enter')
  await expect(w.getByRole('button', { name: 'sqrt(ATT.Pitch**2)', exact: true })).toBeVisible()

  await w.getByRole('checkbox', { name: 'Map', exact: true }).check()
  await w.getByRole('checkbox', { name: 'Data Table' }).check()
  const grid = w.getByRole('grid', { name: 'Messages of the log' })
  await expect(grid.getByRole('row').nth(3)).toContainText('FMT')
  await w.getByRole('combobox', { name: 'Show only' }).click()
  await page.getByRole('option', { name: /^GPS/ }).first().click()
  await expect(grid.getByRole('row').nth(2)).toContainText('GPS')
  // a press on the graph goes there in the table and on the map
  const graph = w.getByRole('img', { name: /^Graph of/ })
  const box = (await graph.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2)
  await expect(grid.locator('[aria-selected=true]')).toBeVisible()
  await expect(w.locator('.lb-here')).toBeVisible()
  // the wheel comes closer, and the button goes back
  await page.mouse.wheel(0, -400)
  await expect(w.getByRole('button', { name: 'Show all of the log' })).toBeVisible()
  await shot(page, 'logs-browse')
  await w.getByRole('button', { name: 'Show all of the log' }).click()

  await w.getByRole('radio', { name: /^Parameters/ }).or(w.getByRole('button', { name: /^Parameters/ })).first().click()
  await w.getByRole('textbox', { name: 'Search parameters' }).fill('FRAME_CLASS')
  await expect(w.getByRole('row').filter({ hasText: 'FRAME_CLASS' })).toBeVisible()

  // the next log starts with the same graph
  await w.getByRole('button', { name: 'Load A Log' }).click()
  await expect(w.getByRole('button', { name: 'ATT.Roll x2 +5', exact: true })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await resize(page, 1000, 720)
  await shot(page, 'logs-browse-light')
})

test('Log Index lists the logs with their flights, flags a damaged one, opens and deletes', async ({ started: { page } }) => {
  const { logDir } = await page.evaluate(call, ['desktop', 'app.info', {}] as const) as { logDir: string }
  const folder = join(logDir, 'QUADROTOR', '1')
  await mkdir(folder, { recursive: true })
  await copyFile(FLIGHT, join(folder, '2026-12-18 02-07-00.bin'))
  await copyFile(FLIGHT, join(folder, 'again.bin'))
  await writeFile(join(folder, 'broken.bin'), Buffer.alloc(9000, 7))
  const w = await openTool(page, 'Log Index')
  const row = (name: string) => w.getByRole('row').filter({ hasText: name })
  await expect(row('2026-12-18 02-07-00.bin')).toContainText('ArduCopter', { timeout: 20_000 })
  await expect(row('2026-12-18 02-07-00.bin').getByRole('img', { name: 'Where it flew' })).toBeVisible()
  await expect(row('broken.bin')).toContainText("Can't be read")
  await expect(row('broken.bin').getByRole('button', { name: 'View Log' })).toBeDisabled()
  await expect(w.getByText('3 logs')).toBeVisible()
  await shot(page, 'logs-index')
  await w.getByRole('textbox', { name: 'Search logs' }).fill('again')
  await expect(w.getByText('1 log', { exact: true })).toBeVisible()
  await w.getByRole('checkbox', { name: 'Select again.bin' }).check()
  await w.getByRole('button', { name: 'Delete Selected' }).click()
  await page.getByRole('alertdialog', { name: 'Delete logs' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await w.getByRole('textbox', { name: 'Search logs' }).fill('')
  await expect(w.getByText('2 logs')).toBeVisible()
})

test.describe('the log viewer, a website', () => {
  // in its place a page that says which log it was given and how large that is
  test.use({ env: async ({}, use) => { // eslint-disable-line no-empty-pattern -- Playwright asks for the braces
    const site = createServer((_q, r) => r.setHeader('content-type', 'text/html').end(`<style>:root{--bg:#010203}</style><body><script>
      const q = new XMLHttpRequest(), url = decodeURIComponent(location.search.split('?file=')[1])
      q.open('GET', url)
      q.responseType = 'arraybuffer'
      q.onload = () => { document.body.textContent = url + ' ' + q.response.byteLength }
      q.onerror = () => { document.body.textContent = 'refused' }
      q.send()
    </script></body>`)).listen(0, '127.0.0.1')
    await once(site, 'listening')
    await use({ TGCS_LOG_VIEWER: `http://127.0.0.1:${(site.address() as AddressInfo).port}/` })
    site.close()
  } })
  test('Review log opens a log in it, in one window, and a text log in the log browser', async ({ started: { app, page, userData } }) => {
    const { size } = await stat(FLIGHT), second = join(userData, 'a second #1.bin'), text = join(userData, 'text.log')
    await copyFile(FLIGHT, second)
    await writeFile(text, 'FMT, 128, 89, FMT, BBnNZ, Type,Length,Name,Format,Columns\n')
    await page.getByRole('tab', { name: 'Logs', exact: true }).click()
    const view = page.getByRole('button', { name: 'Review log', exact: true })
    await choose(app, FLIGHT)
    const [viewer] = await Promise.all([app.waitForEvent('window'), view.click()])
    await expect(viewer.getByText(`log://file/copter-flight.bin ${size}`)).toBeVisible()
    await choose(app, second)
    await view.click()
    await expect(viewer.getByText(`log://file/${encodeURIComponent('a second #1.bin')} ${size}`)).toBeVisible()
    // it has the app's colors over its own, and those of another theme as the app does
    const ground = (p: Page, name: string) => p.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name)
    const same = async () => { await expect.poll(async () => await ground(viewer, '--bg') === await ground(page, '--tk-surface-window')).toBe(true) }
    await same()
    const dark = await ground(viewer, '--bg')
    await page.getByRole('button', { name: 'Use the light theme' }).click()
    await expect.poll(() => ground(viewer, '--bg')).not.toBe(dark)
    await same()
    const titles = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()).filter((t) => t.startsWith('Log Viewer')))
    expect(await titles()).toEqual(['Log Viewer \u2014 a second #1.bin'])
    await choose(app, text)
    await view.click()
    await expect(page.getByRole('dialog', { name: 'Log Browse' })).toBeVisible()
    expect(await titles()).toHaveLength(1)
  })
})

test('the Logs tab makes files of a log, and opens one in the old browser, from its Tools', async ({ started: { app, page, userData } }) => {
  const log = join(userData, 'flight.bin')
  await copyFile(FLIGHT, log)
  await choose(app, log)
  await page.getByRole('tab', { name: 'Logs', exact: true }).click()
  // the folder itself, not where it is
  await app.evaluate(({ shell }) => { shell.openPath = (path) => { (globalThis as { opened?: string }).opened = path; return Promise.resolve('') } })
  await page.getByRole('button', { name: 'Log folder' }).first().click()
  await expect.poll(() => app.evaluate(() => (globalThis as { opened?: string }).opened)).toBe(join(userData, 'TitanGCS', 'logs'))
  const pick = async (name: string) => {
    await page.getByRole('button', { name: /^The log index, and/ }).click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }
  await pick('First person KML')
  await expect(page.getByText('Made flight-fp.kmz', { exact: true })).toBeVisible({ timeout: 20_000 })
  await pick('Create kml + gpx')
  await expect(page.getByText('Made flight.kmz, flight-fp.kmz, flight.gpx', { exact: true })).toBeVisible({ timeout: 20_000 })
  await pick('Review log [legacy]')
  await expect(page.getByRole('dialog', { name: 'Log Browse' }).getByText('ArduCopter V')).toBeVisible({ timeout: 20_000 })
})

test('the Logs tab’s Tools have the log reviews, which open a log and save its parameters', async ({ started: { app, page, userData } }) => {
  await choose(app, FLIGHT)
  await page.getByRole('tab', { name: 'Logs', exact: true }).click()
  const review = async (name: string) => {
    await page.getByRole('button', { name: /^The log index, and/ }).click()
    await page.getByRole('menuitem', { name, exact: true }).click()
    const win = page.getByRole('dialog', { name })
    await win.getByRole('button', { name: 'Open Log' }).first().click()
    await expect(win.getByText('copter-flight.bin')).toBeVisible({ timeout: 20_000 })
    return win
  }
  const report = await review('Hardware Report')
  await expect(report.getByText('ArduCopter V')).toBeVisible({ timeout: 20_000 })
  await expect(report.getByText('IMU 1', { exact: true })).toBeVisible()
  const saved = join(userData, 'saved.param')
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath })) as never }, saved)
  await report.getByRole('radio', { name: 'Parameters' }).or(report.getByRole('button', { name: 'Parameters', exact: true })).first().click()
  await report.getByRole('button', { name: 'Save', exact: true }).first().click()
  await expect.poll(() => readFile(saved, 'utf8').catch(() => '')).toMatch(/^FRAME_CLASS[, \t]+1\b/m)
  await report.getByRole('button', { name: 'Close', exact: true }).click()
  for (const name of ['MAGFit', 'Filter Review', 'PID Review']) {
    const win = await review(name)
    await win.getByRole('button', { name: 'Close', exact: true }).click()
  }
})

function fmt(type: number, length: number, name: string, format: string, columns: string): Buffer {
  const b = Buffer.alloc(89)
  b.set([0xa3, 0x95, 128, type, length])
  b.write(name, 5)
  b.write(format, 9)
  b.write(columns, 25)
  return b
}
/** Raw gyro data, 1000 a second for 20 s: 80 Hz on X, going up from 100 to 300 Hz on Y, and Z still. */
function shakyLog(): Buffer {
  const size = 3 + 8 + 1 + 8 + 12, n = 20_000
  const body = Buffer.alloc(n * size)
  for (let i = 0, o = 0; i < n; i++, o += size) {
    const t = i / 1000, at = BigInt(1_000_000 + i * 1000)
    body.set([0xa3, 0x95, 131], o)
    body.writeBigUInt64LE(at, o + 3)
    body.writeBigUInt64LE(at, o + 12)
    body.writeFloatLE(Math.sin(2 * Math.PI * 80 * t), o + 20)
    body.writeFloatLE(Math.sin(2 * Math.PI * (100 * t + 5 * t * t)), o + 24)
  }
  return Buffer.concat([fmt(128, 89, 'FMT', 'BBnNZ', 'Type,Length,Name,Format,Columns'), fmt(131, size, 'GYR', 'QBQfff', 'TimeUS,I,SampleUS,GyrX,GyrY,GyrZ'), body])
}
/** A dataflash log of attitudes alone, 400 a second: a wave over the flight, and one spike nobody may lose. */
function bigLog(messages: number): Buffer {
  const size = 3 + 8 + 12
  const body = Buffer.alloc(messages * size)
  for (let i = 0, o = 0; i < messages; i++, o += size) {
    body.set([0xa3, 0x95, 130], o)
    body.writeBigUInt64LE(BigInt(1_000_000 + i * 2500), o + 3)
    body.writeFloatLE(i === Math.floor(messages * 0.6) ? 500 : Math.sin(i / 40_000) * 30, o + 11)
    body.writeFloatLE(i % 7, o + 15)
    body.writeFloatLE(i / messages, o + 19)
  }
  return Buffer.concat([fmt(128, 89, 'FMT', 'BBnNZ', 'Type,Length,Name,Format,Columns'), fmt(130, size, 'ATT', 'Qfff', 'TimeUS,Roll,Pitch,Yaw'), body])
}
test('a log of a hundred megabytes is graphed and zoomed without the window standing still', async ({ started: { app, page, userData } }) => {
  test.setTimeout(120_000)
  const path = join(userData, 'big.bin')
  await writeFile(path, bigLog(5_000_000))
  await choose(app, path)
  const w = await openTool(page, 'Review Log [Legacy]')
  await w.getByRole('button', { name: 'Load A Log' }).click()
  await w.getByRole('treeitem', { name: 'ATT', exact: true }).click({ timeout: 60_000 })
  await w.getByRole('treeitem', { name: 'ATT.Roll', exact: true }).click()
  await w.getByRole('treeitem', { name: 'ATT.Yaw', exact: true }).click({ button: 'right' })
  // the spike is one reading of five million
  await expect(w.locator('.lb-key').filter({ hasText: 'ATT.Roll' })).toContainText('to 500', { timeout: 30_000 })
  const box = (await w.getByRole('img', { name: /^Graph of/ }).boundingBox())!
  // How long a frame is can be judged only where the window draws often enough: one that is not shown draws a few frames a
  // second on Windows, each of them longer than what is allowed here
  const fps = await framesPerSecond(page)
  await page.evaluate(() => {
    const g = globalThis as unknown as { worst: number }
    g.worst = 0
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      g.worst = Math.max(g.worst, now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2)
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, i < 25 ? -60 : 60)
    await page.waitForTimeout(20)
  }
  await w.getByRole('checkbox', { name: 'Data Table' }).check()
  const grid = w.getByRole('grid', { name: 'Messages of the log' })
  await grid.focus()
  await page.keyboard.press('End')
  await expect(grid.getByRole('row').filter({ hasText: '5000002' })).toBeVisible()
  const worst = await page.evaluate(() => (globalThis as unknown as { worst: number }).worst)
  console.log(`longest frame while zooming: ${Math.round(worst)} ms, at ${fps} frames a second`)
  if (fps >= SMOOTH) expect(worst).toBeLessThan(400)
  else test.info().annotations.push({ type: 'not judged', description: `the longest frame: the window draws ${fps} frames a second` })
})

test('the Logs tab has a page for each kind, and says what it needs without a vehicle', SMOKE, async ({ started: { page } }) => {
  await page.getByRole('tab', { name: 'Logs', exact: true }).click()
  await expect(page.locator('.dfl').getByText('No data')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Erase All Logs' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await shot(page, 'logs-page-light')
  await page.getByRole('radio', { name: 'Telemetry Logs' }).or(page.getByRole('button', { name: 'Telemetry Logs' })).first().click()
  await expect(page.getByRole('button', { name: 'Load Log' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Graph Log' })).toBeDisabled()
})

test('logs come from a companion computer over SSH, and another computer in its place is not trusted', async ({ started: { page, userData } }) => {
  const remote = join(userData, 'remote')
  await mkdir(remote)
  await copyFile(FLIGHT, join(remote, '7.bin'))
  let server = await sshServer(remote)
  const w = await openTool(page, 'Download Logs over SSH')
  // TP's one line
  await w.getByRole('textbox', { name: 'Host' }).fill(`user:wrong@127.0.0.1:${server.port}/logs/`)
  await w.getByRole('button', { name: 'Refresh' }).click()
  const refused = page.getByRole('alertdialog', { name: 'Getting the list of logs' })
  await expect(refused).toContainText('The user name or the password was refused')
  await refused.getByRole('button', { name: 'OK' }).click()
  await w.getByRole('textbox', { name: 'Password' }).fill('edi:son')
  await w.getByRole('button', { name: 'Refresh' }).click()
  await w.getByRole('checkbox', { name: '7.bin' }).check()
  await w.getByRole('button', { name: /^Download \d|^Download$/ }).click()
  await expect(w.getByRole('status')).toHaveText('Downloaded 1 log')
  const { logDir } = await page.evaluate(call, ['desktop', 'app.info', {}] as const) as { logDir: string }
  const [name] = (await readdir(logDir)).filter((f) => f.endsWith('.bin'))
  expect((await readFile(join(logDir, name!))).equals(await readFile(FLIGHT))).toBe(true)
  await shot(page, 'logs-ssh')
  expect(await readFile(join(userData, 'settings.json'), 'utf8').catch(() => '')).not.toContain('edi:son')

  const { port } = server
  await server.close()
  server = await sshServer(remote, port)
  await w.getByRole('button', { name: 'Refresh' }).click()
  const other = page.getByRole('alertdialog', { name: 'Another computer answers' })
  await expect(other).toBeVisible()
  expect(server.passwords).toEqual([])
  await other.getByRole('button', { name: 'Trust the new one' }).click()
  await expect.poll(() => server.passwords).toEqual(['edi:son'])

  await w.getByRole('button', { name: 'Clear Logs' }).click()
  const sure = page.getByRole('alertdialog', { name: 'Clear Logs' })
  await expect(sure).toContainText('Erase 1 log on 127.0.0.1?')
  await sure.getByRole('button', { name: 'Cancel' }).click()
  expect(await readdir(remote)).toEqual(['7.bin'])
  await w.getByRole('button', { name: 'Clear Logs' }).click()
  await sure.getByRole('button', { name: 'Clear Logs' }).click()
  await expect(w.getByText('There are no .bin files in that folder.')).toBeVisible()
  expect(await readdir(remote)).toEqual([])
  await server.close()
})

test('the analysis, the frequencies and the conversions of a log', async ({ started: { app, page, userData } }) => {
  test.setTimeout(120_000)
  const path = join(userData, 'flight.bin')
  await copyFile(FLIGHT, path)
  await choose(app, path)
  const close = (w: ReturnType<Page['getByRole']>) => w.getByRole('button', { name: 'Close' }).click()

  let w = await openTool(page, 'Auto Analysis')
  await w.getByRole('button', { name: 'Open Log' }).click()
  const tests = w.getByRole('table', { name: 'Tests' })
  await expect(tests.getByRole('row').first()).toBeVisible({ timeout: 30_000 })
  await shot(page, 'logs-analysis')
  await close(w)

  const shaky = join(userData, 'shaky.bin')
  await writeFile(shaky, shakyLog())
  await choose(app, shaky)
  w = await openTool(page, 'FFT')
  await w.getByRole('button', { name: 'Open Log' }).click()
  await expect(w.getByText(/strongest at (79|80)\.\d Hz/).first()).toBeVisible({ timeout: 30_000 })
  await shot(page, 'logs-fft')
  await w.getByRole('checkbox', { name: 'Split axes' }).check()
  await expect(w.getByRole('img', { name: /^Frequencies of/ })).toHaveCount(3)
  await close(w)

  await page.keyboard.press('ControlOrMeta+Shift+L')
  w = page.getByRole('dialog', { name: 'Spectrogram' })
  await w.getByRole('button', { name: 'Open Log' }).click()
  await expect(w.getByRole('img', { name: /over time$/ })).toHaveCount(3, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await shot(page, 'logs-spectrogram')
  // the flight has batches
  await choose(app, path)
  await w.getByRole('button', { name: 'Open Log' }).click()
  await expect(w.getByRole('img', { name: 'Frequencies of GYR1 batches Z over time' })).toBeVisible({ timeout: 30_000 })
  const plain = join(userData, 'plain.bin')
  await writeFile(plain, bigLog(2000))
  await choose(app, plain)
  await w.getByRole('button', { name: 'Open Log' }).click()
  await expect(w.getByText('The log has no batches or raw data of a gyro or an accelerometer.')).toBeVisible({ timeout: 30_000 })
  await close(w)

  w = await openTool(page, 'Convert Logs')
  await w.getByRole('button', { name: 'Pick Logs' }).click()
  await w.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(w.getByRole('status')).toContainText('plain.bin: The log has no GPS positions', { timeout: 30_000 })
  await choose(app, path)
  await w.getByRole('button', { name: 'Pick Logs' }).click()
  for (const [label, file] of [['KML', '.kmz'], ['GPX', '.gpx'], ['CSV', '.csv'], ['.bin to .log', '.log'], ['MATLAB', '.mat'], ['Parameters', '.param'], ['Anonymize Log', '.bin'], ['DashWare Export', '']] as const) {
    await w.getByRole('radio', { name: new RegExp(`^${label.replace('.', '\\.')}`) }).click()
    await w.getByRole('button', { name: 'Convert', exact: true }).click()
    await expect(w.getByRole('status')).toContainText(/^Made .*flight/, { timeout: 30_000 })
    await expect(w.getByRole('status')).toContainText(file)
  }
  await shot(page, 'logs-convert')
  await close(w)

  w = await openTool(page, 'Mag Offsets from Log')
  await w.getByRole('button', { name: 'Pick a Log' }).click()
  await expect(w.getByText('flight.bin')).toBeVisible({ timeout: 30_000 })
  await shot(page, 'logs-mag')
})

test('Re-sort All Logs puts a log in the folder of its vehicle, once it is said yes to, and Sort TLogs those of a folder', async ({ started: { app, page, userData } }) => {
  const { logDir } = await page.evaluate(call, ['desktop', 'app.info', {}] as const) as { logDir: string }
  await mkdir(logDir, { recursive: true })
  await copyFile(FLIGHT, join(logDir, 'loose.bin'))
  // what changed in the last minute may still be being written, and is left alone
  await utimes(join(logDir, 'loose.bin'), new Date('2026-01-01'), new Date('2026-01-01'))
  const ask = async () => {
    await go(page, 'TOOLS')
    await page.getByRole('dialog', { name: 'Tools' }).locator('.row, .kv, .tool, [role=listitem]').filter({ hasText: 'Re-sort All Logs' }).first().getByRole('button').click()
    return page.getByRole('alertdialog', { name: 'Re-sort All Logs' })
  }
  await (await ask()).getByRole('button', { name: 'Cancel' }).click()
  expect(await readdir(logDir)).toContain('loose.bin')
  await (await ask()).getByRole('button', { name: 'Sort', exact: true }).click()
  await expect(page.getByText('1 file moved')).toBeVisible({ timeout: 20_000 })
  expect(await readdir(join(logDir, 'SITL', 'QUADROTOR', '1'))).toContain('loose.bin')

  const card = join(userData, 'card')
  await mkdir(card)
  await copyFile(FLIGHT, join(card, '00000012.bin'))
  await utimes(join(card, '00000012.bin'), new Date('2026-01-01'), new Date('2026-01-01'))
  // just written: left in place, and said. Windows gives a copy the time of what it is a copy of
  await copyFile(FLIGHT, join(card, '00000013.bin'))
  await utimes(join(card, '00000013.bin'), new Date(), new Date())
  await choose(app, card)
  await page.getByRole('dialog', { name: 'Tools' }).locator('.row, .kv, .tool, [role=listitem]').filter({ hasText: 'Sort TLogs' }).first().getByRole('button').click()
  const folder = page.getByRole('alertdialog', { name: 'Sort TLogs' })
  await expect(folder).toContainText(card)
  await folder.getByRole('button', { name: 'Sort', exact: true }).click()
  await expect.poll(() => readdir(join(card, 'SITL', 'QUADROTOR', '1')).catch(() => [])).toEqual(['00000012.bin'])
  const left = page.getByRole('alertdialog', { name: 'Sort TLogs' })
  await expect(left).toContainText(/1 file moved\. 1 log left in place:\s*00000013\.bin: \S/)
  await left.getByRole('button', { name: 'OK' }).click()
  // the log folder's own stay
  expect(await readdir(join(logDir, 'SITL', 'QUADROTOR', '1'))).toContain('loose.bin')

  await page.getByRole('dialog', { name: 'Tools' }).getByRole('button', { name: 'Close' }).click()
  const index = await openTool(page, 'Log Index')
  await expect(index.getByText('loose.bin')).toBeVisible()
  await index.getByRole('button', { name: 'Choose Folder' }).click()
  await expect(index.getByText('00000012.bin')).toBeVisible()
  await expect(index.getByText('loose.bin')).toHaveCount(0)
  await index.getByRole('checkbox', { name: 'Select every log' }).check()
  await index.getByRole('button', { name: 'Delete Selected' }).click()
  await page.getByRole('alertdialog', { name: 'Delete logs' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(index.getByText('There are no logs in this folder.')).toBeVisible()
  await index.getByRole('button', { name: 'Default Folder' }).click()
  await expect(index.getByText('loose.bin')).toBeVisible()
  await page.getByRole('button', { name: 'Use the light theme' }).click()
  await shot(page, 'logs-index-light')
})

test('a graph is saved by name, exported, popped out, and a line of the log found by its number', async ({ started: { app, page, userData } }) => {
  await choose(app, FLIGHT)
  const w = await openTool(page, 'Review Log [Legacy]')
  await w.getByRole('button', { name: 'Load A Log' }).click()
  await w.getByRole('textbox', { name: 'Search messages and fields' }).fill('CTUN.Alt')
  await w.getByRole('treeitem', { name: 'CTUN.Alt', exact: true }).click({ timeout: 20_000 })
  const key = w.locator('.lb-key').filter({ hasText: 'CTUN.Alt' })
  await expect(key).toContainText(/ to /)
  const more = (name: string) => w.getByRole('button', { name: 'More', exact: true }).click().then(() => page.getByRole('menuitem', { name }).click())

  await more('Save this graph')
  const ask = page.getByRole('dialog', { name: 'Save this graph' })
  await ask.getByRole('textbox').fill('My height')
  await ask.getByRole('textbox').press('Enter')
  await more('Clear Graph')
  await expect(key).toHaveCount(0)
  await w.getByRole('combobox', { name: 'Preset graphs' }).click()
  await page.getByRole('option', { name: 'My height' }).click()
  await expect(key).toContainText(/ to /)

  const csv = join(userData, 'graph.csv')
  await app.evaluate(({ dialog }, f) => {
    dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: f })) as never
  }, csv)
  await more('Export the graph')
  await expect.poll(async () => (await readFile(csv, 'utf8').catch(() => '')).split('\n').length).toBeGreaterThan(50)
  expect((await readFile(csv, 'utf8')).split('\n')[0]).toContain('CTUN.Alt')

  await w.getByRole('checkbox', { name: 'Data Table' }).check()
  await w.getByRole('grid', { name: 'Messages of the log' }).focus()
  await page.keyboard.press('ControlOrMeta+G')
  const line = page.getByRole('dialog', { name: 'Line no' })
  await line.getByRole('textbox').fill('x')
  await line.getByRole('textbox').press('Enter')
  await expect(line).toContainText('A number from 1 to')
  await line.getByRole('textbox').fill('9000')
  await line.getByRole('textbox').press('Enter')
  await expect(w.getByRole('grid', { name: 'Messages of the log' }).getByRole('row').filter({ hasText: /^9000/ })).toBeVisible()

  const opened = app.waitForEvent('window')
  await more('In a window of its own')
  const own = await opened
  await expect(own.locator('.lb-key').filter({ hasText: 'CTUN.Alt' })).toContainText(/ to /, { timeout: 20_000 })
  await shot(own, 'logs-popped')
})
