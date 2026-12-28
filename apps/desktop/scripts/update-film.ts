/**
 * Makes the film that Windows' installer plays while it puts a new version in place (resources/installer.nsh):
 * `node apps/desktop/scripts/update-film.ts`, after the splash screen's pictures or src/main/update-page.ts change. It is that page,
 * played once through, without its text, for each size that Windows enlarges by. Windows plays an AVI in 256 colors without any
 * program, and nothing else. Drawn by this computer's Chrome, hidden; TGCS_CHROME as for the browser app's tests.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { chromium } from '@playwright/test'
import { HIGH, LOOP, PICTURES, updatePage, WIDE } from '../src/main/update-page.ts'

/** Windows' clock ticks 64 times a second, and a film that isn't in step with it is played slower */
const FPS = 32
/** The grays are as far apart as makes the splash screen's parts, #1f1f1f, one of them and no other: less to keep */
const GRAY = 0x1f / 8, GRAYS = Math.ceil(255 / GRAY) + 1, ORANGES = 32, ORANGE = [0xff, 0x91, 0x1b] as const
const root = join(import.meta.dirname, '..')

/** The colors of a PNG as Chrome makes it: 8 bits each, 3 or 4 to a pixel. */
function pixels(png: Buffer): { width: number; height: number; at: (x: number, y: number) => number; data: Uint8Array; each: number } {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), each = png[25] === 6 ? 4 : 3, row = width * each
  const parts: Buffer[] = []
  for (let i = 8; i < png.length; i += 12 + png.readUInt32BE(i)) if (png.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(png.subarray(i + 8, i + 8 + png.readUInt32BE(i)))
  const raw = inflateSync(Buffer.concat(parts)), data = new Uint8Array(row * height)
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (row + 1)]!, from = y * (row + 1) + 1, to = y * row
    for (let x = 0; x < row; x++) {
      const a = x < each ? 0 : data[to + x - each]!, b = y ? data[to + x - row]! : 0, c = x < each || !y ? 0 : data[to + x - row - each]!
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
      data[to + x] = raw[from + x]! + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind]!
    }
  }
  return { width, height, data, each, at: (x, y) => to(x, y) }
  function to(x: number, y: number) { return y * row + x * each }
}
/** The color's place in the film's 256: grays, and then orange from black on. */
const color = (r: number, g: number, b: number) => (r - b > 12 ? GRAYS + Math.round((r / 255) * (ORANGES - 1)) : Math.round(g / GRAY))
const colors = Buffer.alloc(1024)
for (let i = 0; i < 256; i++) {
  const [r, g, b] = i < GRAYS ? Array.from({ length: 3 }, () => Math.min(255, Math.round(i * GRAY))) : ORANGE.map((c) => Math.round((c * Math.min(ORANGES - 1, i - GRAYS)) / (ORANGES - 1)))
  colors.set([b!, g!, r!, 0], i * 4)
}
/** One picture in Windows' RLE8: runs, and what is not repeated as it is. From the lowest line up. With the one `before` it, only what is another. */
function rle(picture: Uint8Array, width: number, height: number, before?: Uint8Array): Buffer {
  const out: number[] = []
  for (let y = height - 1; y >= 0; y--) {
    const line = picture.subarray(y * width, (y + 1) * width), was = before?.subarray(y * width, (y + 1) * width)
    const same = (x: number) => {
      let n = 0
      while (was && x + n < width && was[x + n] === line[x + n]) n++
      return n
    }
    const run = (x: number) => {
      let n = 1
      while (n < 255 && x + n < width && line[x + n] === line[x]) n++
      return n
    }
    for (let x = 0; x < width;) {
      let still = same(x)
      if (x + still === width) break
      if (still > 3) {
        for (; still > 0; still -= 255) out.push(0, 2, Math.min(255, still), 0)
        x += same(x)
      }
      const n = run(x)
      if (n > 2) {
        out.push(n, line[x]!)
        x += n
        continue
      }
      let end = x
      while (end < width && end - x < 254 && run(end) < 4 && (!was || same(end) < 5)) end++
      const loose = end - x
      if (loose < 3) for (; x < end; x++) out.push(1, line[x]!)
      else {
        out.push(0, loose, ...line.subarray(x, end))
        if (loose % 2) out.push(0)
        x = end
      }
    }
    out.push(0, y ? 0 : 1)
  }
  return Buffer.from(out)
}
const chunk = (id: string, ...body: Buffer[]) => {
  const size = body.reduce((n, b) => n + b.length, 0), head = Buffer.alloc(8)
  head.write(id, 'latin1')
  head.writeUInt32LE(size, 4)
  return Buffer.concat([head, ...body, Buffer.alloc(size % 2)])
}
const list = (kind: string, id: string, ...body: Buffer[]) => chunk(kind, Buffer.from(id, 'latin1'), ...body)
const u32 = (...n: number[]) => Buffer.from(Uint32Array.from(n).buffer)
/** An AVI of one stream. https://learn.microsoft.com/windows/win32/directshow/avi-riff-file-reference */
function avi(frames: { body: Buffer; whole: boolean }[], width: number, height: number): Buffer {
  const largest = Math.max(...frames.map((f) => f.body.length)), kept = frames.map((f) => chunk('00db', f.body))
  const rect = Buffer.alloc(8)
  rect.writeInt16LE(width, 4)
  rect.writeInt16LE(height, 6)
  let at = 4
  const index = kept.map((k, i) => {
    const entry = Buffer.concat([Buffer.from('00db'), u32(frames[i]!.whole ? 0x10 : 0, at, frames[i]!.body.length)])
    at += k.length
    return entry
  })
  return list('RIFF', 'AVI ',
    list('LIST', 'hdrl', chunk('avih', u32(Math.floor(1000 / FPS) * 1000, largest * FPS, 0, 0x10, frames.length, 0, 1, largest, width, height, 0, 0, 0, 0)),
      list('LIST', 'strl', chunk('strh', Buffer.from('vidsmrle'), u32(0, 0, 0, 1, FPS, 0, frames.length, largest, 0, 0), rect),
        chunk('strf', u32(40, width, height, 1 | (8 << 16), 1, largest, 0, 0, 256, 0), colors))),
    list('LIST', 'movi', ...kept), chunk('idx1', ...index),
    // what it was made from: the test tells one that is out of date by it
    list('LIST', 'INFO', chunk('ICMT', Buffer.from(sum))))
}

const pictures = PICTURES.map((n) => `data:image/webp;base64,${readFileSync(join(root, 'renderer', `${n}.webp`)).toString('base64')}`)
const sum = createHash('sha256').update(updatePage(pictures)).digest('hex')

const executablePath = process.env['TGCS_CHROME']
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
const film = async (percent: number) => {
  const page = await browser.newPage({ viewport: { width: WIDE, height: HIGH }, deviceScaleFactor: percent / 100 })
  await page.setContent(updatePage(pictures))
  await page.addStyleTag({ content: '#foot{display:none!important}' })
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
  const frames: { body: Buffer; whole: boolean }[] = []
  let width = 0, height = 0, before: Uint8Array | undefined
  for (let i = 0; i < (LOOP / 1000) * FPS; i++) {
    await page.evaluate((t) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = t } }, (i * 1000) / FPS)
    const p = pixels(await page.screenshot())
    const picture = new Uint8Array(p.width * p.height)
    for (let k = 0, at = 0; k < picture.length; k++, at += p.each) picture[k] = color(p.data[at]!, p.data[at + 1]!, p.data[at + 2]!)
    frames.push({ body: rle(picture, width = p.width, height = p.height, before), whole: !before })
    before = picture
  }
  const file = avi(frames, width, height)
  writeFileSync(join(process.argv[2] ?? join(root, 'resources'), `update-${percent}.avi`), file)
  console.log(`${percent} %: ${width} x ${height}, ${(file.length / 1e6).toFixed(1)} MB`)
}
await Promise.all([100, 125, 150, 200].map(film))
await browser.close()
