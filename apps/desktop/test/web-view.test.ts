/** The websites of a window end with its page: Electron would leave them drawn over the next one, with their ports open. */
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { beforeEach, expect, it, vi } from 'vitest'

const made = vi.hoisted(() => ({ sessions: new Map<string, unknown>(), pages: [] as { close(): void; closed: boolean }[] }))
vi.mock('electron', async () => {
  const { EventEmitter: Events } = await import('node:events')
  return {
    shell: {}, webContents: { fromFrame: (frame: unknown) => frame },
    session: {
      fromPartition: (name: string) => {
        if (!made.sessions.has(name)) made.sessions.set(name, Object.assign(new Events(), { setPermissionRequestHandler: () => undefined, setPermissionCheckHandler: () => undefined }))
        return made.sessions.get(name)
      },
    },
    WebContentsView: class {
      webContents = Object.assign(new Events(), {
        closed: false, setWindowOpenHandler: () => undefined, loadURL: () => Promise.resolve(),
        isDestroyed(this: { closed: boolean }) { return this.closed },
        close(this: { closed: boolean }) { this.closed = true },
      })
      constructor() { made.pages.push(this.webContents) }
      setVisible() { /* nothing to see */ }
      setBounds() { /* nothing to see */ }
    },
  }
})
vi.mock('../src/main/errors.ts', () => ({ underTest: false }))
const { WebViews } = await import('../src/main/web-view.ts')

function open() {
  const children = new Set<unknown>()
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: { getZoomFactor: () => 1 }, contentView: { addChildView: (v: unknown) => children.add(v), removeChildView: (v: unknown) => children.delete(v) } })
  const web = new WebViews(win as unknown as BrowserWindow), told: [string, unknown][] = []
  const load = () => web.page((e, d) => told.push([e, d]))
  load()
  return { win, web, children, told, load, show: () => web.handlers['webview.show']({ tool: 'am32', bounds: { x: 0, y: 0, width: 10, height: 10 } } as never, undefined as never) }
}
const session = () => made.sessions.get('persist:web-am32') as EventEmitter
beforeEach(() => {
  made.sessions.clear()
  made.pages.length = 0
})

it('a page that is loaded again has none of the old one’s sites', async () => {
  const w = open()
  await w.show()
  w.load()
  expect([w.children.size, made.pages.map((p) => p.closed), session().listenerCount('select-serial-port')]).toEqual([0, [true], 0])
  await w.show()
  expect([w.children.size, made.pages.map((p) => p.closed), session().listenerCount('select-serial-port')]).toEqual([1, [true, false], 1])
  w.win.emit('closed')
  expect(made.pages.every((p) => p.closed)).toBe(true)
})
it('a site’s choice of a port is asked in the window it is in', async () => {
  const a = open(), b = open()
  await a.show()
  await b.show()
  const answer = vi.fn()
  session().emit('select-serial-port', { preventDefault: () => undefined }, [{ portId: '1', portName: 'COM3' }], made.pages[1], answer)
  const asked = (w: typeof a) => w.told.filter(([e]) => e === 'webviewDevices').length
  expect([asked(a), asked(b)]).toEqual([0, 1])
  // and is given up with the page
  b.load()
  expect([answer.mock.calls, session().listenerCount('serial-port-added')]).toEqual([[['']], 0])
})
