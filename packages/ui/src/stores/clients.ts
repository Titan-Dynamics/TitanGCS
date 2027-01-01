import { t } from '@tgcs/i18n'
import type { desktopMethods, DesktopEvents } from '@tgcs/core/api/desktop.ts'
import type { LinkEvents, linkMethods } from '@tgcs/core/api/link.ts'
import type { servicesMethods, ServicesEvents } from '@tgcs/core/api/services.ts'
import { createClient, RemoteError, type AnyMethods, type Client, type Port } from '@tgcs/core/rpc/index.ts'

export interface Channel<M extends AnyMethods, E> extends Client<M, E> {
  /** a new port: the first, or the one to a process that was started again */
  attach(port: Port, restarted?: boolean): void
  /** the process died: what was asked of it fails, and what is asked from now on waits for the next port */
  detach(): void
  /** called with each port, now if there is one; `restarted` when the process lost what it knew */
  onAttach(cb: (restarted: boolean) => void): () => void
}

type Heard = (method: string, params: Readonly<Record<string, unknown>>, answer: Promise<unknown>) => void
let heard: Heard | undefined
/** Told of every call that is made, for the statistics (analytics/index.ts). */
export const onCalls = (cb: Heard): void => void (heard = cb)

/** A client that outlives its port. Calls made before there is one wait for it; listeners carry over to the next. */
export function channel<M extends AnyMethods, E>(): Channel<M, E> {
  let client: Client<M, E> | undefined
  let waiting: ((c: Client<M, E>) => void)[] = []
  const attached = new Set<(restarted: boolean) => void>()
  const listeners = new Map<symbol, { on(c: Client<M, E>): () => void; off?: (() => void) | undefined }>()
  const detach = () => {
    const old = client
    client = undefined
    for (const l of listeners.values()) l.off?.()
    old?.close()
  }
  return {
    attach(port, restarted = false) {
      detach()
      const c = createClient<M, E>(port)
      client = c
      for (const l of listeners.values()) l.off = l.on(c)
      for (const go of waiting.splice(0)) go(c)
      for (const cb of attached) cb(restarted)
    },
    detach,
    onAttach(cb) {
      attached.add(cb)
      if (client) cb(false)
      return () => attached.delete(cb)
    },
    async call(method, params, options) {
      const c = client ?? (await new Promise<Client<M, E>>((resolve, reject) => {
        const go = (c: Client<M, E>) => resolve(c)
        waiting.push(go)
        options?.signal?.addEventListener('abort', () => {
          waiting = waiting.filter((w) => w !== go)
          reject(new RemoteError('AbortError', 'Canceled'))
        }, { once: true })
      }))
      const answer = c.call(method, params, options)
      heard?.(String(method), params as Readonly<Record<string, unknown>>, answer)
      return answer
    },
    on(event, cb) {
      const id = Symbol(event)
      const on = (c: Client<M, E>) => c.on(event, cb)
      listeners.set(id, { on, off: client && on(client) })
      return () => {
        listeners.get(id)?.off?.()
        listeners.delete(id)
      }
    },
    close: detach,
  }
}

/** The link host: connections, vehicles, commands, parameters, missions. */
export const link = channel<typeof linkMethods, LinkEvents>()
/** Tiles, elevation, SITL, logs. */
export const services = channel<typeof servicesMethods, ServicesEvents>()
const main = channel<typeof desktopMethods, DesktopEvents>()
interface FileWindow { title: string; filters?: readonly { name: string; extensions: readonly string[] }[] }
/** What a window for a file is for, by which the folder last chosen in it is kept: one kind of file, whether opened or saved, else what its title says. */
export function kindOf({ title, filters }: FileWindow): string {
  const first = filters?.[0]
  return first && !first.extensions.includes('*') ? `${first.name} ${first.extensions[0]}` : title
}
/** What the system's own window for a file says, in the language chosen: it is no element of the page (jsx/translate.ts). */
function said<P>(method: PropertyKey, params: P): P {
  if (!String(method).startsWith('file.choose')) return params
  const { title, filters } = params as FileWindow
  return { ...params, title: t(title), ...(filters && { filters: filters.map((f) => ({ ...f, name: t(f.name) })) }) }
}
const ofKind = <P>(method: PropertyKey, params: P): P => (/^file\.(open|save|choose)/.test(String(method)) ? { ...params, kind: kindOf(params as FileWindow) } : params)
/** The main process: settings, files, windows. */
export const desktop: typeof main = { ...main, call: (method, params, options) => main.call(method, said(method, ofKind(method, params)), options) }

/** A browser's port as the rpc's. */
export function portOf(port: MessagePort): Port {
  return {
    postMessage: (m, transfer) => port.postMessage(m, (transfer ?? []) as Transferable[]),
    onMessage(cb) {
      const listener = (e: MessageEvent) => cb(e.data)
      port.addEventListener('message', listener)
      port.start()
      return () => port.removeEventListener('message', listener)
    },
  }
}

export const channels = { link, services, desktop }
type Name = keyof typeof channels
export interface ConnectOptions {
  /** channels something else answers: the fake */
  except?: readonly Name[]
  onDown?: (name: Name) => void
  onRestart?: (name: Name) => void
}
/** Asks the preload script for the ports. It answers with one message for each, and again when a process was restarted. */
export function connectPorts({ except = [], onDown, onRestart }: ConnectOptions = {}): void {
  window.addEventListener('message', (e: MessageEvent<{ type?: string; name?: Name; restarted?: boolean }>) => {
    if (e.source !== window || typeof e.data !== 'object' || !e.data.name || !Object.hasOwn(channels, e.data.name)) return
    const { type, name, restarted } = e.data
    if (except.includes(name)) return
    if (type === 'tgcs:down') {
      channels[name].detach()
      onDown?.(name)
    } else if (type === 'tgcs:port' && e.ports[0]) {
      channels[name].attach(portOf(e.ports[0]), restarted)
      if (restarted) onRestart?.(name)
    }
  })
  window.postMessage('tgcs:ready', location.origin)
}
