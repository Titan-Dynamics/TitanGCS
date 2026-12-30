import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, relative, isAbsolute } from 'node:path'
import { net, protocol, session } from 'electron'
import type { Tile, TileReply, TileRequest } from '../shared/ports.ts'
import type { Host } from './hosts.ts'
import { LOG_SCHEME } from './log-viewer.ts'

export const devUrl = process.env['TGCS_DEV_URL']
/** Where the interface is served from: its own origin, so the pages share storage and nothing else is same-origin. */
export const origin = devUrl ? new URL(devUrl).origin : 'app://tgcs'

const policy = (dev: boolean) => [
  "default-src 'none'",
  // wasm-unsafe-eval: a plugin may bring a library that is WebAssembly (speech to text, say). It compiles, and reaches nothing more than script does
  `script-src 'self' 'wasm-unsafe-eval'${dev ? " 'unsafe-inline'" : ''}`,
  `style-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
  "img-src 'self' data: blob: tile:",
  "font-src 'self'",
  // the statistics (packages/ui/src/analytics), which can be turned off
  `connect-src 'self' tile: https://api.open-meteo.com https://gibs.earthdata.nasa.gov https://view.eumetsat.int https://api.rainviewer.com https://tilecache.rainviewer.com https://noaa-gfs-bdp-pds.s3.amazonaws.com https://us.i.posthog.com${dev ? ' ws://localhost:*' : ''}`,
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  // the pages of plugins, each from an origin of its own (pluginPolicy)
  'frame-src app:',
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.stl': 'model/stl',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
}

/** Before the app is ready. `tile` is not a standard scheme: a standard one's host is lower-cased, and provider names are not. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
    // a log of this computer, to the log viewer's window alone (log-viewer.ts)
    { scheme: LOG_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
    { scheme: 'tile', privileges: { secure: true, supportFetchAPI: true, corsEnabled: true } },
  ])
}

/** A file of a folder by its path under it, and nothing outside it. */
async function fileOf(from: string, path: string, dev: boolean, csp = policy(dev)): Promise<Response> {
  const file = join(from, path), inside = relative(from, file)
  if (inside.startsWith('..') || isAbsolute(inside)) return new Response(null, { status: 403 })
  try {
    return new Response(await readFile(file), {
      headers: { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}
const PLUGINS = '/plugins/'
/**
 * A plugin's page has an origin of its own, `app://plugin-<its folder under the plugins' folder, as hex>`: nothing of the app, nor of
 * another plugin, is in its reach, and what the browser gives a page (storage, and the microphone where the plugin may use it) it has
 * as itself. Its files are answered there as they lie in its folder.
 */
const PLUGIN_HOST = /^plugin-((?:[0-9a-f]{2})+)$/
let pluginsFolder = ''
/** The folder of the plugin whose page `url` (or origin) is, under the plugins' folder; undefined for anything else. */
export function pluginFolderOf(url: string | undefined): string | undefined {
  if (!url || !URL.canParse(url)) return undefined
  const at = new URL(url), hex = at.protocol === 'app:' ? PLUGIN_HOST.exec(at.host)?.[1] : undefined
  if (!hex || !pluginsFolder) return undefined
  const folder = join(pluginsFolder, Buffer.from(hex, 'hex').toString('utf8')), inside = relative(pluginsFolder, folder)
  return !inside || inside.startsWith('..') || isAbsolute(inside) ? undefined : folder
}
/** The permissions of the plugin whose page asks, as its plugin.json has them now. */
export function pluginPermissions(url: string | undefined): string[] {
  const folder = pluginFolderOf(url)
  if (!folder) return []
  try {
    const { permissions } = JSON.parse(readFileSync(join(folder, 'plugin.json'), 'utf8').replace(/^\uFEFF/, '')) as { permissions?: unknown }
    return Array.isArray(permissions) ? permissions.filter((p): p is string => typeof p === 'string') : []
  } catch {
    return []
  }
}
/** What a plugin's page may load: its own files and the app's script for pages; and it may ask any server, as its worker may. */
const pluginPolicy = [
  "default-src 'none'", `script-src 'self' 'wasm-unsafe-eval' ${origin}`, "style-src 'self'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "connect-src 'self' https: http: wss: ws:", "worker-src 'self' blob:", "media-src 'self' blob: data:",
  "base-uri 'none'", "form-action 'none'", `frame-ancestors ${origin}`,
].join('; ')
/** The page itself: empty but for the app's script, which the app names (`helper`) and which is the app's own or nothing. */
const PAGE = '/__page'
function pluginPage(url: URL, plugins: string, dev: boolean): Promise<Response> | Response | undefined {
  pluginsFolder = plugins
  const folder = pluginFolderOf(url.href)
  if (!folder) return undefined
  if (url.pathname !== PAGE) return fileOf(folder, decodeURIComponent(url.pathname), dev, pluginPolicy)
  const helper = url.searchParams.get('helper') ?? ''
  // by its start: a URL of the app's scheme has no origin where this runs
  if (!URL.canParse(helper) || !new URL(helper).href.startsWith(`${origin}/`)) return new Response(null, { status: 403 })
  return new Response(`<!doctype html><meta charset="utf-8"><script src="${new URL(helper).href.replace(/["<>&]/g, encodeURIComponent)}"></script>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': pluginPolicy, 'X-Content-Type-Options': 'nosniff' },
  })
}
/** `plugins`: the folder of the plugins, whose files a plugin's worker imports from /plugins/. */
export function serveApp(plugins: string): void {
  pluginsFolder = plugins
  if (devUrl) {
    session.defaultSession.webRequest.onHeadersReceived({ urls: [`${origin}/*`] }, ({ responseHeaders }, done) =>
      done({ responseHeaders: { ...responseHeaders, 'Content-Security-Policy': [policy(true)] } }))
    // the development server has the interface, not the plugins' folder: those files are answered here, everything else goes on to it
    protocol.handle('http', (request) => {
      const url = new URL(request.url)
      if (url.origin === origin && url.pathname.startsWith(PLUGINS)) return fileOf(plugins, decodeURIComponent(url.pathname).slice(PLUGINS.length), true)
      return net.fetch(request, { bypassCustomProtocolHandlers: true })
    })
    // and the plugins' pages, which are of the app's scheme here too
    protocol.handle('app', (request) => pluginPage(new URL(request.url), plugins, true) ?? new Response(null, { status: 403 }))
    return
  }
  const root = join(import.meta.dirname, 'renderer')
  protocol.handle('app', (request) => {
    const url = new URL(request.url)
    if (url.host !== 'tgcs') return pluginPage(url, plugins, false) ?? new Response(null, { status: 403 })
    const path = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)
    return path.startsWith(PLUGINS) ? fileOf(plugins, path.slice(PLUGINS.length), false) : fileOf(root, path, false)
  })
}

/** `tile://{provider}/{z}/{x}/{y}`, answered by the services process. */
export function serveTiles(services: Host): { fail(): void } {
  const waiting = new Map<number, (r: Omit<TileReply, 'tile'>) => void>()
  let next = 1
  services.onMessage = (m) => {
    const { tile, ...reply } = m as TileReply
    waiting.get(tile)?.(reply)
    waiting.delete(tile)
  }
  const ask = (q: Omit<TileRequest, 'tile'>) => new Promise<Tile | null>((resolve, reject) => {
    if (!services.running) return reject(new Error('The services process is not running'))
    const tile = next++
    waiting.set(tile, ({ found, error }) => (error === undefined ? resolve(found ?? null) : reject(new Error(error))))
    services.send({ tile, ...q } satisfies TileRequest)
  })
  protocol.handle('tile', async (request) => {
    const headers = { 'Access-Control-Allow-Origin': origin }
    const [, provider, z, x, y] = /^tile:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(request.url) ?? []
    if (!provider) return new Response(null, { status: 400, headers })
    try {
      const tile = await ask({ provider: decodeURIComponent(provider), z: Number(z), x: Number(x), y: Number(y) })
      if (!tile) return new Response(null, { status: 404, headers })
      return new Response(new Uint8Array(tile.bytes), { headers: { ...headers, 'Content-Type': tile.type } })
    } catch (e) {
      return new Response(String(e), { status: 502, headers })
    }
  })
  return {
    /** the process died: what was asked of it will not be answered */
    fail() {
      for (const cb of waiting.values()) cb({ error: 'The services process stopped' })
      waiting.clear()
    },
  }
}
