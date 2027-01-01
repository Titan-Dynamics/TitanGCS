import { z } from 'zod'
import { method } from '../rpc/index.ts'

/** What plugins send to a vehicle beside its commands. host/plugins.ts */
export const pluginLinkMethods = {
  /** One message by its name, its fields as in the definition; one left out is 0 */
  'vehicle.sendMessage': method(z.object({ vehicle: z.string(), name: z.string(), fields: z.record(z.string(), z.unknown()) })).returns<void>(),
} as const
/** Whether a plugin may ask this address: http or https, or ws or wss for a `socket`. Any server, on the internet or the local network. */
export function webAddress(url: string, socket = false): boolean {
  return (socket ? /^wss?:\/\/[^/\s]/i : /^https?:\/\/[^/\s]/i).test(url)
}
/** A plugin of {data}/plugins: a folder, or a zip of one. */
export interface PluginFolder {
  /** the folder's name, or the zip's without `.zip` */
  folder: string
  /** where its files are under {data}/plugins, when that is not `folder`: a zip's, unpacked */
  files?: string | undefined
  /** plugin.json as it was read, or why it could not be */
  manifest?: unknown
  error?: string | undefined
}
/** A log of the log folder, for a plugin that may read them: `name` is its place under that folder. */
export interface PluginLog { name: string; path: string; size: number; modified: number }
/** What a plugin's WebSocket said: a message as text or as bytes, or that it is closed (after which nothing more comes). */
export type PluginSocketEvent = { id: string } & ({ type: 'message'; text?: string; bytes?: Uint8Array } | { type: 'close'; code: number; reason: string })
export interface PluginServicesEvents { pluginSocket: PluginSocketEvent }
/**
 * What a plugin's native part said: a message for its worker, a line it wrote to its console, or that its process ended (after
 * which nothing more comes). `error`: what it last wrote to its error output, where it ended by itself.
 */
export type PluginNativeEvent = { id: string } & ({ type: 'message'; data: unknown } | { type: 'log'; text: string; error: boolean } | { type: 'exit'; code: number | null; error: string })
export interface PluginDesktopEvents { pluginNative: PluginNativeEvent }
/** The file of a plugin that is its native part, as plugin.json may name it: in the plugin's folder. */
export const NATIVE_FILE = /^(?!\/)(?!.*\.\.)[\w./ -]+\.[cm]?js$/
/**
 * A plugin's native part (plugin.json `native`): a program of Node's in a process of its own, which the main process starts, as it
 * does the link host's. It has what Node has, and so everything the person may do on this computer: the plugin names the
 * permission `native`, and the person agreed to it. docs/plugins.md, Native part.
 */
export const pluginDesktopMethods = {
  /** Starts it, by the plugin's folder name; one that runs already is ended first. Answers once its file is loaded. */
  'plugins.nativeStart': method(z.object({ id: z.string().min(1).max(200) })).returns<void>(),
  /** To its `plugin.onMessage`. Refused when it does not run. */
  'plugins.nativeSend': method(z.object({ id: z.string(), data: z.unknown() })).returns<void>(),
  /** Asks it to end (`plugin.onStop`), and ends it after three seconds if it has not. */
  'plugins.nativeStop': method(z.object({ id: z.string() })).returns<void>(),
  /** Opens the folder a plugin's native part keeps its files in, made if it isn't there. */
  'plugins.openData': method(z.object({ id: z.string().min(1).max(200) })).returns<void>(),
} as const
export interface PluginFetched { status: number; headers: Record<string, string>; bytes: Uint8Array }
const asked = z.object({
  url: z.string().max(8192), method: z.string().regex(/^[A-Za-z]+$/).default('GET'),
  headers: z.record(z.string(), z.string()).default({}), body: z.string().max(4_000_000).optional(),
  /** ms to wait for the answer: 30 s with none, 5 minutes at most */
  timeout: z.number().int().min(1000).max(300_000).optional(),
})
export const pluginServicesMethods = {
  'plugins.list': method(z.object({})).returns<{ path: string; folders: PluginFolder[] }>(),
  /** Every log under the log folder, newest first; none is opened. */
  'plugins.logs': method(z.object({})).returns<PluginLog[]>(),
  /** What a plugin asks of a server, by http or https. 100 MB and 30 s at most, unless `timeout` asks for longer. */
  'plugins.fetch': method(asked).returns<PluginFetched>(),
  /**
   * The same, answered as soon as the server's status and headers are there: the answer's body comes after it in parts, as `pluginSocket`
   * events of `id` (`message` with bytes; `close` with 1000 at its end, or 1006 and why it broke off). `plugins.socketClose` gives it up.
   * `timeout` is for the status alone: a body may come for as long as it does.
   */
  'plugins.fetchOpen': method(asked.extend({ id: z.string().min(1).max(200) })).returns<Omit<PluginFetched, 'bytes'>>(),
  /**
   * A WebSocket, by ws or wss, under an `id` the window chose. Answers once it is open; what it
   * says from then on are `pluginSocket` events. One that cannot be opened is the error.
   */
  'plugins.socketOpen': method(z.object({ id: z.string().min(1).max(200), url: z.string().max(8192), protocols: z.array(z.string().max(200)).max(16).default([]) })).returns<void>(),
  'plugins.socketSend': method(z.object({ id: z.string(), text: z.string().max(4_000_000).optional(), bytes: z.instanceof(Uint8Array).optional() })).returns<void>(),
  'plugins.socketClose': method(z.object({ id: z.string() })).returns<void>(),
} as const
