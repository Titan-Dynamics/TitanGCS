/**
 * The worker's own `fetch` and `WebSocket`, through the host. The page's content policy lets nothing out of a worker, and a server
 * would have to allow the app's page (CORS): the app asks in the plugin's place, so that a plugin, and a library it brings, goes
 * online as anywhere else.
 */
import type { PluginHost, Socket } from './api.ts'

type Net = PluginHost['net']
const bodyOf = async (body: unknown): Promise<string | undefined> => {
  if (body === undefined || body === null) return undefined
  if (typeof body === 'string') return body
  if (body instanceof URLSearchParams) return body.toString()
  if (body instanceof Blob) return body.text()
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return new TextDecoder().decode(body as ArrayBuffer)
  throw new TypeError('A plugin sends text: a string, URLSearchParams, a Blob or bytes of text')
}
export const fetchThrough = (net: Net): typeof fetch => async (input, init = {}) => {
  const asked = input instanceof Request ? input : undefined
  const headers = Object.fromEntries(new Headers(init.headers ?? asked?.headers))
  const body = await bodyOf(init.body ?? (asked && asked.method !== 'GET' && asked.method !== 'HEAD' ? await asked.text() : undefined))
  const signal = init.signal ?? asked?.signal
  signal?.throwIfAborted()
  // as it comes: a reader of `body` has each part as the server sends it, and `text()` and `json()` wait for all of it
  const a = await net.stream(asked ? asked.url : String(input), { method: init.method ?? asked?.method ?? 'GET', headers, ...(body !== undefined && { body }) })
  const empty = a.status === 204 || a.status === 205 || a.status === 304
  if (empty) a.cancel()
  else signal?.addEventListener('abort', () => { a.cancel(signal.reason) }, { once: true })
  return new Response(empty ? null : a.body, { status: a.status, headers: a.headers })
}
/** As the standard's: `onopen`, `onmessage`, `onclose`, `onerror` and their events, `send`, `close`, `readyState`. Binary comes as an ArrayBuffer. */
export const socketThrough = (net: Net): typeof WebSocket => {
  class PluginSocket extends EventTarget {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readonly CONNECTING = 0
    readonly OPEN = 1
    readonly CLOSING = 2
    readonly CLOSED = 3
    readonly url: string
    readyState = 0
    binaryType: BinaryType = 'arraybuffer'
    readonly protocol = ''
    readonly extensions = ''
    readonly bufferedAmount = 0
    onopen: ((e: Event) => void) | null = null
    onmessage: ((e: MessageEvent) => void) | null = null
    onclose: ((e: CloseEvent) => void) | null = null
    onerror: ((e: Event) => void) | null = null
    #socket: Socket | undefined
    constructor(url: string | URL, protocols: string | string[] = []) {
      super()
      this.url = String(url)
      net.connect(this.url, typeof protocols === 'string' ? [protocols] : protocols).then((s) => {
        this.#socket = s
        if (this.readyState !== 0) return void s.close()
        s.onMessage((data) => { this.#tell('message', new MessageEvent('message', { data: typeof data === 'string' ? data : data.slice().buffer })) })
        s.onClose((e) => { this.#closed(e.code, e.reason) })
        this.readyState = 1
        this.#tell('open', new Event('open'))
      }, () => {
        this.#tell('error', new Event('error'))
        this.#closed(1006, '')
      })
    }
    #tell(name: 'open' | 'message' | 'close' | 'error', e: Event): void {
      (this[`on${name}`] as ((e: Event) => void) | null)?.call(this, e)
      this.dispatchEvent(e)
    }
    #closed(code: number, reason: string): void {
      if (this.readyState === 3) return
      this.readyState = 3
      this.#tell('close', new CloseEvent('close', { code, reason, wasClean: code === 1000 }))
    }
    send(data: string | ArrayBufferLike | ArrayBufferView | Blob): void {
      if (this.readyState !== 1 || !this.#socket) throw new DOMException('The connection is not open', 'InvalidStateError')
      const s = this.#socket
      if (typeof data === 'string') void s.send(data)
      else if (data instanceof Blob) void data.arrayBuffer().then((b) => s.send(new Uint8Array(b)))
      else void s.send(ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice() : new Uint8Array(data).slice())
    }
    close(): void {
      if (this.readyState >= 2) return
      this.readyState = 2
      void this.#socket?.close()
    }
  }
  return PluginSocket as unknown as typeof WebSocket
}
