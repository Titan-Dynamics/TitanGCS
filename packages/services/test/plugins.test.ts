/** What the services do for plugins: a server asked on a plugin's behalf, its WebSockets, and the logs it may read. */
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { PluginSocketEvent } from '@tgcs/core/api/plugins.ts'
import { strToU8, zipSync } from 'fflate'
import { fetchFor, listLogs, listPlugins, seedExamples, socketsFor, streamsFor } from '../src/plugins/plugins.ts'
import examples from '../src/plugins/examples.json' with { type: 'json' }

const ask = (url: string, more: object = {}) => ({ url, method: 'GET', headers: {}, ...more })
const never = new AbortController().signal
/** A server by the addresses it has. */
const server = (pages: Record<string, string | Uint8Array>) => {
  const asked: { url: string; method: string; body: unknown }[] = []
  const fetch = ((url: string, init: RequestInit = {}) => {
    asked.push({ url, method: init.method ?? 'GET', body: init.body })
    const page = pages[url]
    if (page === undefined) return Promise.resolve(new Response('no', { status: 404 }))
    return Promise.resolve(new Response(page as BodyInit, { headers: { 'Content-Type': 'text/plain' } }))
  }) as typeof globalThis.fetch
  return { fetch, asked }
}

describe('a plugin’s request whose answer comes in parts', () => {
  const parts = (texts: string[], then?: Error) => new ReadableStream<Uint8Array>({
    start(c) { for (const t of texts) c.enqueue(new TextEncoder().encode(t)); if (then) c.error(then); else c.close() },
  })
  const settle = () => new Promise((r) => setTimeout(r, 5))
  it('the status first, then each part as an event, and its end', async () => {
    const events: PluginSocketEvent[] = []
    const streams = streamsFor((async () => new Response(parts(['a', 'b']), { status: 201, headers: { 'Content-Type': 'text/event-stream' } })) as typeof fetch, (e) => events.push(e))
    expect(await streams.open({ ...ask('https://api.example.com/events'), id: 'p:1' }, never)).toEqual({ status: 201, headers: { 'content-type': 'text/event-stream' } })
    await settle()
    expect(events.map((e) => e.type === 'message' ? new TextDecoder().decode(e.bytes) : e.code)).toEqual(['a', 'b', 1000])
  })
  it('one that breaks off says why, one that is given up is aborted, and only http and https are asked', async () => {
    const events: PluginSocketEvent[] = []
    const broken = streamsFor((async () => new Response(parts(['a'], new Error('reset')))) as typeof fetch, (e) => events.push(e))
    await broken.open({ ...ask('https://api.example.com/x'), id: 'p:1' }, never)
    await settle()
    expect(events.at(-1)).toEqual({ id: 'p:1', type: 'close', code: 1006, reason: 'reset' })
    let aborted = false
    const hanging = streamsFor((async (_url: string, init: RequestInit) => new Response(new ReadableStream<Uint8Array>({ start(c) { init.signal!.addEventListener('abort', () => { aborted = true; c.error(new Error('aborted')) }) } }))) as typeof fetch, (e) => events.push(e))
    await hanging.open({ ...ask('https://api.example.com/long'), id: 'p:2' }, never)
    hanging.close('p:2')
    await settle()
    expect(aborted).toBe(true)
    expect(events.at(-1)).toEqual({ id: 'p:2', type: 'close', code: 1006, reason: 'Given up' })
    await expect(hanging.open({ ...ask('file:///etc/passwd'), id: 'p:3' }, never)).rejects.toThrow(/http or https alone/)
  })
})
describe('a plugin’s request', () => {
  it('is answered by any server, by http or https, with the status, the headers and the bytes', async () => {
    const { fetch, asked } = server({ 'https://api.example.com/x': 'hello', 'http://192.168.1.20:8080/status': 'up' })
    const a = await fetchFor(fetch, ask('https://api.example.com/x', { method: 'post', body: 'b' }), never)
    expect([a.status, a.headers['content-type'], new TextDecoder().decode(a.bytes)]).toEqual([200, 'text/plain', 'hello'])
    expect(new TextDecoder().decode((await fetchFor(fetch, ask('http://192.168.1.20:8080/status'), never)).bytes)).toBe('up')
    expect(asked).toEqual([{ url: 'https://api.example.com/x', method: 'POST', body: 'b' }, { url: 'http://192.168.1.20:8080/status', method: 'GET', body: undefined }])
    expect((await fetchFor(fetch, ask('https://api.example.com/none'), never)).status).toBe(404)
  })
  it('asks by http or https alone: no file, and nothing that is no address', async () => {
    const { fetch, asked } = server({})
    for (const url of ['file:///etc/passwd', 'ftp://api.example.com/', 'api.example.com', '']) await expect(fetchFor(fetch, ask(url), never), url).rejects.toThrow(/http or https/)
    expect(asked).toEqual([])
  })
  it('waits as long as the plugin asks, and no longer', async () => {
    const hung: typeof globalThis.fetch = (_, init) => new Promise((_resolve, reject) => { init!.signal!.addEventListener('abort', () => { reject(init!.signal!.reason as Error) }) })
    const began = Date.now()
    await expect(fetchFor(hung, { ...ask('https://api.example.com/slow'), timeout: 40 }, never)).rejects.toThrow()
    expect(Date.now() - began).toBeLessThan(2000)
  })
  it('refuses an answer that is too large', async () => {
    const { fetch } = server({ 'https://api.example.com/big': new Uint8Array(100_000_001) })
    await expect(fetchFor(fetch, ask('https://api.example.com/big'), never)).rejects.toThrow(/larger/)
  })
})

describe('a plugin’s WebSocket', () => {
  /** A WebSocket that is opened, spoken to and closed by hand. */
  class Fake extends EventTarget {
    binaryType = ''
    readyState = 0
    sent: unknown[] = []
    constructor(readonly url: string, readonly protocols: string[]) { super() }
    send(data: unknown) { this.sent.push(data) }
    close(code = 1005) { this.readyState = 3; this.dispatchEvent(Object.assign(new Event('close'), { code, reason: 'done' })) }
    opened() { this.readyState = 1; this.dispatchEvent(new Event('open')) }
    says(data: unknown) { this.dispatchEvent(Object.assign(new Event('message'), { data })) }
  }
  const made: Fake[] = []
  const start = () => {
    made.length = 0
    const events: PluginSocketEvent[] = []
    return { events, sockets: socketsFor((url, protocols) => { const f = new Fake(url, protocols); made.push(f); return f as unknown as WebSocket }, (e) => { events.push(e) }) }
  }
  it('opens to any server by ws or wss, and tells what it says and that it closed', async () => {
    const { sockets, events } = start()
    const open = sockets.open({ id: 'p:1', url: 'ws://192.168.1.20:9000/feed', protocols: ['v1'] }, never)
    expect([made[0]!.url, made[0]!.protocols, made[0]!.binaryType]).toEqual(['ws://192.168.1.20:9000/feed', ['v1'], 'arraybuffer'])
    made[0]!.opened()
    await open
    sockets.send({ id: 'p:1', text: 'hello' })
    sockets.send({ id: 'p:1', bytes: new Uint8Array([1, 2]) })
    expect(made[0]!.sent).toEqual(['hello', new Uint8Array([1, 2])])
    made[0]!.says('text')
    made[0]!.says(new Uint8Array([7, 8]).buffer)
    sockets.close('p:1')
    expect(events).toEqual([{ id: 'p:1', type: 'message', text: 'text' }, { id: 'p:1', type: 'message', bytes: new Uint8Array([7, 8]) }, { id: 'p:1', type: 'close', code: 1000, reason: 'done' }])
    expect(() => { sockets.send({ id: 'p:1', text: 'late' }) }).toThrow(/closed/)
  })
  it('one that is not accepted is the error, and nothing is told of it', async () => {
    const { sockets, events } = start()
    const open = sockets.open({ id: 'p:1', url: 'wss://feed.example.com/', protocols: [] }, never)
    made[0]!.close()
    await expect(open).rejects.toThrow(/feed.example.com did not accept/)
    await expect(sockets.open({ id: 'p:2', url: 'https://feed.example.com/', protocols: [] }, never)).rejects.toThrow(/ws or wss/)
    expect(events).toEqual([])
  })
})

describe('the plugins of the folder', () => {
  let dir: string | undefined
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })
  const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])))
  const json = (name: string) => JSON.stringify({ name, version: '1.2.3' })
  it('are a folder each, or a zip of one: with plugin.json at its top, or in the one folder it holds', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-plugins-'))
    await mkdir(join(dir, 'folder'))
    await writeFile(join(dir, 'folder', 'plugin.json'), json('Folder'))
    await writeFile(join(dir, 'flat.zip'), zip({ 'plugin.json': json('Flat'), 'index.js': 'export default {}', 'lib/a.js': 'export const a = 1' }))
    await writeFile(join(dir, 'nested.zip'), zip({ 'repo-main/plugin.json': json('Nested'), 'repo-main/index.js': 'export default {}', '__MACOSX/repo-main/._index.js': 'x', 'repo-main/.git/config': 'x' }))
    await writeFile(join(dir, 'notes.txt'), 'not a plugin')
    expect(await listPlugins(dir)).toEqual([
      { folder: 'flat', files: '.zip/flat', manifest: { name: 'Flat', version: '1.2.3' } },
      { folder: 'folder', manifest: { name: 'Folder', version: '1.2.3' } },
      { folder: 'nested', files: '.zip/nested', manifest: { name: 'Nested', version: '1.2.3' } },
    ])
    expect(await readFile(join(dir, '.zip', 'flat', 'lib', 'a.js'), 'utf8')).toBe('export const a = 1')
    expect((await readdir(join(dir, '.zip', 'nested'))).sort()).toEqual(['.source', 'index.js', 'plugin.json'])
  })
  it('a zip is unpacked again when it changes, the folder of its name comes before it, and what it left goes with it', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-plugins-'))
    await writeFile(join(dir, 'p.zip'), zip({ 'plugin.json': json('One'), 'old.js': '' }))
    await utimes(join(dir, 'p.zip'), 1000, 1000)
    expect((await listPlugins(dir))[0]!.manifest).toMatchObject({ name: 'One' })
    await writeFile(join(dir, 'p.zip'), zip({ 'plugin.json': json('Two') }))
    expect((await listPlugins(dir))[0]!.manifest).toMatchObject({ name: 'Two' })
    expect(await readdir(join(dir, '.zip', 'p'))).not.toContain('old.js')
    await mkdir(join(dir, 'p'))
    await writeFile(join(dir, 'p', 'plugin.json'), json('Worked on'))
    expect(await listPlugins(dir)).toEqual([{ folder: 'p', manifest: { name: 'Worked on', version: '1.2.3' } }])
    expect(await readdir(join(dir, '.zip'))).toEqual([])
  })
  it('a zip that is none, one without plugin.json and one with a file of no place in it are told why, and none writes outside its folder', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-plugins-'))
    await writeFile(join(dir, 'bad.zip'), 'not a zip')
    await writeFile(join(dir, 'empty.zip'), zip({ 'index.js': '' }))
    await writeFile(join(dir, 'out.zip'), zip({ 'plugin.json': json('Out'), '/evil.js': '' }))
    await writeFile(join(dir, 'up.zip'), zip({ 'plugin.json': json('Up'), 'a/../../../evil.js': '' }))
    const [bad, empty, out, up] = await listPlugins(dir)
    expect(bad!.error).toMatch(/^bad\.zip: /)
    expect(empty).toMatchObject({ folder: 'empty', error: 'It has no plugin.json' })
    expect(out!.error).toBe('out.zip: It has a file outside its folder')
    // a part that starts with a dot is left out, `..` among them
    expect(up).toMatchObject({ folder: 'up', manifest: { name: 'Up' } })
    expect([...await readdir(dir), ...await readdir(join(dir, '..'))]).not.toContain('evil.js')
  })
})

describe('the examples the app comes with', () => {
  let dir: string | undefined
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })
  const from = join(import.meta.dirname, '../../plugins/examples')
  it('examples.json is what packages/plugins/examples holds (corepack pnpm gen:plugins)', async () => {
    const names = (await readdir(from, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort()
    expect(Object.keys(examples)).toEqual(names)
    for (const name of names) {
      const files = (await readdir(join(from, name), { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => join(e.parentPath, e.name).slice(join(from, name).length + 1).replaceAll('\\', '/')).sort()
      expect(Object.keys((examples as Record<string, Record<string, string>>)[name]!), name).toEqual(files)
      for (const file of files) expect((examples as Record<string, Record<string, string>>)[name]![file], `${name}/${file}`).toBe(await readFile(join(from, name, file), 'utf8'))
    }
  })
  const one = (index: string) => ({ demo: { 'plugin.json': JSON.stringify({ name: 'Demo' }), 'index.js': index } })
  it('are put into the plugins folder, as plugins like any other', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-plugins-'))
    await seedExamples(dir)
    expect((await listPlugins(dir)).map((p) => [p.folder, (p.manifest as { name: string }).name, p.error])).toEqual([['lrh-dashboard', 'LRH Dashboard', undefined], ['terrain-radar', 'Terrain Radar', undefined]])
    expect((await readdir(join(dir, 'terrain-radar'))).sort()).toEqual(['index.js', 'page.js', 'plugin.json', 'radar.js'])
    // a later app's new example comes beside what is there
    await seedExamples(dir, { ...examples, other: { 'plugin.json': JSON.stringify({ name: 'Other' }), 'lib/a.js': '' } })
    expect((await listPlugins(dir)).map((p) => p.folder)).toEqual(['lrh-dashboard', 'other', 'terrain-radar'])
    expect(await readFile(join(dir, 'other', 'lib', 'a.js'), 'utf8')).toBe('')
  })
  it('an app with another version of one puts it in place of what is there: changed, added to, or deleted', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-plugins-'))
    const index = () => readFile(join(dir!, 'demo', 'index.js'), 'utf8')
    await seedExamples(dir, one('v1'))
    await writeFile(join(dir, 'demo', 'index.js'), 'mine')
    await writeFile(join(dir, 'demo', 'extra.js'), 'mine too')
    // the same app again: nothing is written
    await seedExamples(dir, one('v1'))
    expect(await index()).toBe('mine')
    await seedExamples(dir, one('v2'))
    expect(await index()).toBe('v2')
    expect((await readdir(join(dir, 'demo'))).sort()).toEqual(['index.js', 'plugin.json'])
    // deleted: gone while the app is the same one, and back with the next
    await rm(join(dir, 'demo'), { recursive: true })
    await seedExamples(dir, one('v2'))
    expect(await listPlugins(dir)).toEqual([])
    await seedExamples(dir, one('v3'))
    expect(await index()).toBe('v3')
  })
  it('a folder of an example’s name that the app has no record of is written over; so is one under the first form of the record', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-plugins-'))
    await mkdir(join(dir, 'demo'))
    await writeFile(join(dir, 'demo', 'index.js'), 'the first one')
    await writeFile(join(dir, '.examples'), 'demo\n')
    await seedExamples(dir, one('v2'))
    expect(await readFile(join(dir, 'demo', 'index.js'), 'utf8')).toBe('v2')
    expect(JSON.parse(await readFile(join(dir, '.examples'), 'utf8'))).toEqual({ demo: expect.stringMatching(/^[0-9a-f]{8}$/) as string })
  })
})

describe('the logs a plugin may read', () => {
  let dir: string | undefined
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })
  it('are those of the log folder and the folders in it, newest first, by their place in it', async () => {
    dir = await mkdtemp(join(tmpdir(), 'tgcs-plugin-logs-'))
    await mkdir(join(dir, 'QUADROTOR', '1'), { recursive: true })
    await writeFile(join(dir, 'old.tlog'), 'a')
    await writeFile(join(dir, 'QUADROTOR', '1', 'new.bin'), 'bb')
    await writeFile(join(dir, 'notes.txt'), 'c')
    await utimes(join(dir, 'old.tlog'), 1000, 1000)
    await utimes(join(dir, 'QUADROTOR', '1', 'new.bin'), 2000, 2000)
    const logs = await listLogs(dir)
    expect(logs.map((l) => [l.name, l.size])).toEqual([['QUADROTOR/1/new.bin', 2], ['old.tlog', 1]])
    expect(logs[0]!.path).toBe(join(dir, 'QUADROTOR', '1', 'new.bin'))
    expect(await listLogs(join(dir, 'none'))).toEqual([])
  })
})
