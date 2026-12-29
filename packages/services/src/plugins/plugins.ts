/** The plugins in {data}/plugins: a folder for each, or a zip of one, with its plugin.json. TP PluginLoader.cs LoadAll. */
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { webAddress, type PluginFetched, type PluginFolder, type PluginLog, type PluginSocketEvent, type pluginServicesMethods } from '@tgcs/core/api/plugins.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import { unzipSync } from 'fflate'
import examples from './examples.json' with { type: 'json' }

/** Where the zips are unpacked, under the plugins' folder: no plugin is looked for in a folder whose name starts with a dot. */
const UNPACKED = '.zip'
const FILES = 2000, UNPACKED_MOST = 500_000_000
/** What a zip holds besides the plugin: a Mac's own notes, and hidden files. */
const beside = (name: string): boolean => name.endsWith('/') || name.split('/').some((part) => part.startsWith('.') || part === '__MACOSX')
/**
 * A zip's files into `to`, once for each zip as it is: its size and time are kept beside them. plugin.json is at its top, or in the
 * one folder at its top, as a zip of a folder and one downloaded from a repository are.
 */
export async function unpack(zip: string, to: string): Promise<void> {
  const { size, mtimeMs } = await stat(zip), source = `${size} ${mtimeMs}`
  if (await readFile(join(to, '.source'), 'utf8').catch(() => undefined) === source) return
  let total = 0, count = 0
  const files = Object.entries(unzipSync(new Uint8Array(await readFile(zip)), { filter: (f) => {
    if (beside(f.name)) return false
    total += f.originalSize
    if (++count > FILES || total > UNPACKED_MOST) throw new Error(`It holds more than ${FILES} files or ${UNPACKED_MOST / 1_000_000} MB`)
    return true
  } }))
  const top = files[0]?.[0].split('/')[0] ?? ''
  const within = !files.some(([name]) => name === 'plugin.json') && files.every(([name]) => name.startsWith(`${top}/`)) ? top.length + 1 : 0
  await rm(to, { recursive: true, force: true }).catch(() => undefined)
  for (const [name, bytes] of files) {
    const parts = name.slice(within).split('/')
    if (name.includes('\\') || parts.some((part) => part === '' || part === '..' || part.includes(':'))) throw new Error('It has a file outside its folder')
    await mkdir(join(to, ...parts.slice(0, -1)), { recursive: true })
    await writeFile(join(to, ...parts), bytes)
  }
  await writeFile(join(to, '.source'), source)
}
const manifestOf = async (folder: string, at: string): Promise<PluginFolder> => {
  try {
    return { folder, manifest: JSON.parse((await readFile(join(at, 'plugin.json'), 'utf8')).replace(/^\uFEFF/, '')) as unknown }
  } catch (e) {
    return { folder, error: (e as { code?: string }).code === 'ENOENT' ? 'It has no plugin.json' : `plugin.json: ${e instanceof Error ? e.message : String(e)}` }
  }
}
/** A folder for each plugin, or a zip of one. Where both have a name, the folder is the plugin: it is the one being worked on. */
export async function listPlugins(path: string): Promise<PluginFolder[]> {
  await mkdir(path, { recursive: true })
  const all = (await readdir(path, { withFileTypes: true })).filter((f) => !f.name.startsWith('.'))
  const isZip = (name: string): boolean => /\.zip$/i.test(name)
  const folders = all.filter((f) => (f.isDirectory() || f.isSymbolicLink()) && !isZip(f.name)).map((f) => f.name)
  const zips = all.filter((f) => (f.isFile() || f.isSymbolicLink()) && isZip(f.name)).map((f) => f.name).filter((name) => !folders.includes(name.slice(0, -4)))
  // what a zip that is gone left behind
  for (const old of await readdir(join(path, UNPACKED)).catch(() => [])) if (!zips.some((z) => z.slice(0, -4) === old)) await rm(join(path, UNPACKED, old), { recursive: true, force: true }).catch(() => undefined)
  const list = await Promise.all([
    ...folders.map((name) => manifestOf(name, join(path, name))),
    ...zips.map(async (zip): Promise<PluginFolder> => {
      const folder = zip.slice(0, -4), files = `${UNPACKED}/${folder}`
      try {
        await unpack(join(path, zip), join(path, UNPACKED, folder))
      } catch (e) {
        return { folder, error: `${zip}: ${e instanceof Error ? e.message : String(e)}` }
      }
      return { ...await manifestOf(folder, join(path, UNPACKED, folder)), files }
    }),
  ])
  return list.sort((a, b) => (a.folder < b.folder ? -1 : 1))
}
/** In the plugins' folder: which of each example the app put there, by its name. No plugin is looked for in a file whose name starts with a dot. */
const SEEDED = '.examples'
/** A sum of an example's files, to tell one app's from the next one's (FNV-1a; nothing is kept secret by it). */
function sumOf(files: Record<string, string>): string {
  let h = 0x811c9dc5
  for (const name of Object.keys(files).sort()) for (const text of [name, '\0', files[name]!, '\0']) for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
  return h.toString(16).padStart(8, '0')
}
/**
 * The examples the app comes with (packages/plugins/examples), put into the plugins' folder as plugins like any other. Their
 * folders are the app's: an app that comes with another version of one puts it in place of what is there, changed or deleted or
 * not. Whoever wants to change an example copies its folder under another name (docs/plugins.md).
 */
export async function seedExamples(path: string, all: Record<string, Record<string, string>> = examples): Promise<void> {
  const text = await readFile(join(path, SEEDED), 'utf8').catch(() => '')
  let had: Record<string, string> = {}
  // anything but this app's own record (none yet, or an earlier form of it) is no record: every example is written
  try { had = JSON.parse(text) as Record<string, string> } catch { /* none */ }
  const now = Object.fromEntries(Object.entries(all).map(([name, files]) => [name, sumOf(files)]))
  for (const [name, files] of Object.entries(all)) {
    if (had[name] === now[name]) continue
    await rm(join(path, name), { recursive: true, force: true })
    for (const [file, content] of Object.entries(files)) {
      const parts = file.split('/')
      await mkdir(join(path, name, ...parts.slice(0, -1)), { recursive: true })
      await writeFile(join(path, name, ...parts), content)
    }
  }
  if (JSON.stringify(now) !== JSON.stringify(had)) {
    await mkdir(path, { recursive: true })
    await writeFile(join(path, SEEDED), `${JSON.stringify(now, null, 1)}\n`)
  }
}
/** Every log under the log folder, newest first. */
export async function listLogs(logDir: string): Promise<PluginLog[]> {
  const logs: PluginLog[] = []
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const f of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      const path = join(folder, f.name)
      if (f.isDirectory()) { if (depth < 4) await walk(path, depth + 1) } else if (/\.(tlog|bin|log|ulg)$/i.test(f.name)) {
        const s = await stat(path).catch(() => undefined)
        if (s) logs.push({ name: relative(logDir, path).replaceAll('\\', '/'), path, size: s.size, modified: s.mtimeMs })
      }
    }
  }
  await walk(logDir, 0)
  return logs.sort((a, b) => b.modified - a.modified)
}

const MOST = 100_000_000, WAIT = 30_000, LONGEST = 300_000
type Asked = { url: string; method: string; headers: Record<string, string>; body?: string | undefined; timeout?: number | undefined }
/** A plugin's request to a server: any one, by http or https. It is made here and not in the plugin's worker, so that no server has to allow the app's page (CORS). */
export async function fetchFor(fetch: typeof globalThis.fetch, q: Asked, signal: AbortSignal): Promise<PluginFetched> {
  if (!webAddress(q.url)) throw new Error(`${hostOf(q.url)} can be asked by http or https alone`)
  const method = q.method.toUpperCase()
  const r = await fetch(q.url, {
    method, headers: q.headers, ...(q.body !== undefined && method !== 'GET' && method !== 'HEAD' && { body: q.body }), credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(LONGEST, q.timeout ?? WAIT))]),
  })
  return { status: r.status, headers: Object.fromEntries(r.headers), bytes: await read(r) }
}
/**
 * A plugin's request whose answer is passed on as it comes (server-sent events, a long download): the status and headers first, then
 * the body in the parts the server sends, as events of `id`. `close(id)` gives it up.
 */
export function streamsFor(fetch: typeof globalThis.fetch, emit: (e: PluginSocketEvent) => void) {
  const open = new Map<string, AbortController>()
  return {
    open: async (q: Asked & { id: string }, signal: AbortSignal): Promise<Omit<PluginFetched, 'bytes'>> => {
      if (!webAddress(q.url)) throw new Error(`${hostOf(q.url)} can be asked by http or https alone`)
      const method = q.method.toUpperCase(), over = new AbortController()
      // the wait is for the status: what comes after it may take as long as it does
      const late = setTimeout(() => { over.abort(new DOMException('The server did not answer in time', 'TimeoutError')) }, Math.min(LONGEST, q.timeout ?? WAIT))
      const given = () => { over.abort() }
      signal.addEventListener('abort', given, { once: true })
      let r: Response
      try {
        r = await fetch(q.url, { method, headers: q.headers, ...(q.body !== undefined && method !== 'GET' && method !== 'HEAD' && { body: q.body }), credentials: 'omit', signal: over.signal })
      } finally {
        clearTimeout(late)
        signal.removeEventListener('abort', given)
      }
      open.set(q.id, over)
      void (async () => {
        let size = 0
        try {
          for await (const part of (r.body ?? []) as AsyncIterable<Uint8Array>) {
            size += part.length
            if (size > MOST) throw new Error(`The answer is larger than ${MOST / 1_000_000} MB`)
            emit({ id: q.id, type: 'message', bytes: new Uint8Array(part) })
          }
          emit({ id: q.id, type: 'close', code: 1000, reason: '' })
        } catch (e) {
          emit({ id: q.id, type: 'close', code: 1006, reason: over.signal.aborted ? 'Given up' : e instanceof Error ? e.message : String(e) })
        } finally {
          open.delete(q.id)
        }
      })()
      return { status: r.status, headers: Object.fromEntries(r.headers) }
    },
    close: (id: string): void => { open.get(id)?.abort() },
  }
}
const hostOf = (url: string): string => URL.canParse(url) ? new URL(url).host : 'That address'
async function read(r: Response): Promise<Uint8Array> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of (r.body ?? []) as AsyncIterable<Uint8Array>) {
    size += part.length
    if (size > MOST) throw new Error(`The answer is larger than ${MOST / 1_000_000} MB`)
    parts.push(part)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.length }
  return all
}

/** As many WebSockets as the plugins may have open at once, all together. */
const SOCKETS = 32
export type SocketMaker = (url: string, protocols: string[]) => WebSocket
/** The plugins' WebSockets. They are opened here and not in the plugin's worker, which the page's content policy lets nothing out of. */
export function socketsFor(make: SocketMaker, emit: (e: PluginSocketEvent) => void) {
  const open = new Map<string, WebSocket>()
  const close = (id: string): void => { open.get(id)?.close(1000) }
  return {
    open: (q: { id: string; url: string; protocols: string[] }, signal: AbortSignal): Promise<void> => new Promise<void>((resolve, reject) => {
      if (!webAddress(q.url, true)) throw new Error(`${hostOf(q.url)} can be connected to by ws or wss alone`)
      if (open.size >= SOCKETS) throw new Error(`No more than ${SOCKETS} connections can be open at once`)
      const ws = make(q.url, q.protocols)
      ws.binaryType = 'arraybuffer'
      open.set(q.id, ws)
      let opened = false
      signal.addEventListener('abort', () => { if (!opened) ws.close() }, { once: true })
      ws.addEventListener('open', () => { opened = true; resolve() })
      ws.addEventListener('message', (e: MessageEvent) => { emit(typeof e.data === 'string' ? { id: q.id, type: 'message', text: e.data } : { id: q.id, type: 'message', bytes: new Uint8Array(e.data as ArrayBuffer) }) })
      ws.addEventListener('close', (e: CloseEvent) => {
        if (open.get(q.id) === ws) open.delete(q.id)
        if (opened) emit({ id: q.id, type: 'close', code: e.code, reason: e.reason })
        else reject(new Error(`${hostOf(q.url)} did not accept the connection`))
      })
    }),
    send: (q: { id: string; text?: string | undefined; bytes?: Uint8Array | undefined }): void => {
      const ws = open.get(q.id)
      if (!ws || ws.readyState !== 1) throw new Error('The connection is closed')
      ws.send(q.text ?? (q.bytes ? new Uint8Array(q.bytes) : ''))
    },
    close,
  }
}

export const pluginHandlers = (dataDir: string, logDir: string, fetch: typeof globalThis.fetch, emit: (e: PluginSocketEvent) => void, make: SocketMaker = (url, protocols) => new WebSocket(url, protocols)): Handlers<typeof pluginServicesMethods> => {
  const path = join(dataDir, 'plugins'), sockets = socketsFor(make, emit), streams = streamsFor(fetch, emit)
  return {
    'plugins.socketOpen': (q, { signal }) => sockets.open(q, signal),
    'plugins.socketSend': (q) => { sockets.send(q) },
    'plugins.socketClose': (q) => { sockets.close(q.id); streams.close(q.id) },
    'plugins.fetchOpen': (q, { signal }) => streams.open(q, signal),
    'plugins.list': async () => {
      // a folder that cannot be written still lists what it has
      await seedExamples(path).catch(() => undefined)
      return { path, folders: await listPlugins(path) }
    },
    'plugins.logs': () => listLogs(logDir),
    'plugins.fetch': (q, { signal }) => fetchFor(fetch, q, signal),
  }
}
