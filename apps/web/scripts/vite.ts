/** How the page and its two workers are built: code written for Node gets src/shims in place of Node's modules and native packages. */
import { readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import type { InlineConfig, Plugin, PluginOption } from 'vite'
import { relay } from './relay.ts'

export const root = join(import.meta.dirname, '..')
const shim = (name: string): string => join(root, 'src/shims', `${name}.ts`)
/** Those with a shim of their own; every other one of Node's that is used is in unavailable.ts. */
const own: Record<string, string> = {
  crypto: 'crypto', events: 'events', fs: 'fs', 'fs/promises': 'fs-promises', os: 'os', path: 'path', readline: 'readline', 'timers/promises': 'timers-promises', util: 'util', zlib: 'zlib',
}
const without = ['child_process', 'dgram', 'dns/promises', 'http', 'https', 'module', 'net', 'tls', 'url', 'worker_threads']
const packages: Record<string, string> = { serialport: 'serialport', ws: 'ws', usb: 'usb', ssh2: 'unavailable', 'bonjour-service': 'unavailable' }

export const shims: Plugin = {
  name: 'tgcs-shims', enforce: 'pre',
  resolveId(id) {
    const name = id.replace(/^node:/, '')
    if (Object.hasOwn(packages, id)) return shim(packages[id]!)
    if (!builtinModules.includes(name) || (!id.startsWith('node:') && name !== 'fs')) return null
    if (Object.hasOwn(own, name)) return shim(own[name]!)
    if (without.includes(name)) return shim('unavailable')
    throw new Error(`node:${name} has no shim: add one to src/shims`)
  },
}
const JSX = '@tgcs/ui/jsx'
/**
 * React, whose elements are made by packages/ui/src/jsx, which translates their texts. For the app from source its plugin has Vite
 * bundle that apart, with a dictionary of its own in which no language is ever set: it is taken from there by its path instead.
 */
export const elements: PluginOption = [react({ jsxImportSource: JSX }), {
  name: 'tgcs-jsx',
  config(c) {
    const list = c.optimizeDeps
    if (list?.include) list.include = list.include.filter((name) => !name.startsWith(JSX))
    return { resolve: { alias: { [JSX]: join(root, '../../packages/ui/src/jsx') } } }
  },
}]
/** The relay, beside the pages that Vite serves. */
const relayed: Plugin = {
  name: 'tgcs-relay',
  configureServer: (server) => void server.middlewares.use((q, r, next) => { if (!relay(q, r)) next() }),
}
/**
 * Every style of the app in one layer, under the theme's (packages/ui/src/theme/theme.ts), so that a theme's rule wins without having
 * to be more particular than the one it changes; and under that what no theme can change.
 */
export const layers: Plugin = {
  name: 'layers', enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('.css')) return null
    return { code: `@layer guard,app,theme;@layer ${id.endsWith('/theme/guard.css') ? 'guard' : 'app'}{${code}\n}`, map: null }
  },
}
const { version } = JSON.parse(readFileSync(join(root, '../desktop/package.json'), 'utf8')) as { version: string }
export const dist = process.env['TGCS_WEB_DIST'] ?? join(root, 'dist')

export const config: InlineConfig = {
  configFile: false, root, plugins: [shims, layers, elements, relayed], logLevel: 'warn',
  // with the build's number behind it, as the desktop app has (apps/desktop/src/main/version.ts)
  define: { TGCS_VERSION: JSON.stringify(process.env['TGCS_BUILD'] ? `${version}.${process.env['TGCS_BUILD']}` : version), TGCS_CHANNEL: JSON.stringify(process.env['TGCS_CHANNEL'] ?? '') },
  worker: { format: 'es', plugins: () => [shims] },
  // a pre-bundled copy is not the one whose worker packages/ui/src/map/worker.ts names; geotiff reads files by node:fs
  optimizeDeps: { exclude: ['maplibre-gl', 'geotiff'] },
  build: { outDir: dist, emptyOutDir: true, target: ['chrome140', 'safari16.4'], chunkSizeWarningLimit: 4000, assetsInlineLimit: 0, sourcemap: true },
}
