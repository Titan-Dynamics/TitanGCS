import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { Readable } from 'node:stream'
import { app, BrowserWindow, dialog, screen, session, shell, type BrowserWindowConstructorOptions } from 'electron'
import { underTest } from './errors.ts'

/** A test puts a page of its own in its place. */
const site = (underTest && process.env['TGCS_LOG_VIEWER']) || 'https://titan-dynamics.github.io/UAVLogViewer/'
/** What the site has the log from: it is read from this computer, and nothing is sent anywhere. */
export const LOG_SCHEME = 'log'
/** of the screen's width and height */
const SHARE = 0.85

/**
 * View Log's window: the UAV Log Viewer, a website, on a log of this computer. One at a time, as the viewer has one log: another
 * takes its place, and the window comes to the front. The site may read that one log and no other file.
 */
export class LogViewer {
  readonly #options: BrowserWindowConstructorOptions
  #win: BrowserWindow | undefined
  #path = ''

  /** `options`: what every window of the app has. */
  constructor(options: BrowserWindowConstructorOptions) {
    this.#options = options
  }
  async show(path: string, app: BrowserWindow): Promise<void> {
    if (!(await stat(path)).isFile()) throw new Error(`${basename(path)} is not a file`)
    this.#path = path
    const win = (this.#win ??= this.#open(app))
    win.setTitle(`Log Viewer \u2014 ${basename(path)}`)
    this.#load(win)
    if (underTest) return
    if (win.isMinimized()) win.restore()
    win.show()
  }
  close(): void {
    this.#win?.close()
  }

  #open(beside: BrowserWindow): BrowserWindow {
    const s = session.fromPartition('persist:log-viewer')
    const own = new URL(site).origin
    if (!s.protocol.isProtocolHandled(LOG_SCHEME)) s.protocol.handle(LOG_SCHEME, async ({ url }) => {
      const path = this.#path
      if (decodeURIComponent(new URL(url).pathname.slice(1)) !== basename(path)) return new Response(null, { status: 404 })
      const { size } = await stat(path)
      return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
        headers: { 'content-type': 'application/octet-stream', 'content-length': String(size), 'access-control-allow-origin': own },
      })
    })
    const may = (permission: string) => permission === 'fullscreen' || permission === 'clipboard-sanitized-write'
    s.setPermissionRequestHandler((_c, permission, done) => done(may(permission)))
    s.setPermissionCheckHandler((_c, permission) => may(permission))

    const { bounds, workArea } = screen.getDisplayMatching(beside.getBounds())
    const width = Math.min(Math.round(bounds.width * SHARE), workArea.width), height = Math.min(Math.round(bounds.height * SHARE), workArea.height)
    const at = { x: workArea.x + Math.round((workArea.width - width) / 2), y: workArea.y + Math.round((workArea.height - height) / 2) }
    const web = { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false }
    const win = new BrowserWindow({ width, height, ...at, minWidth: 640, minHeight: 400, ...this.#options, webPreferences: web })
    if (underTest) win.showInactive()
    win.on('page-title-updated', (e) => e.preventDefault())
    win.on('closed', () => { this.#win = undefined })
    this.#rules(win, own)
    return win
  }
  /** It stays on its site: a link to another opens in the person's browser. The site opens a plot in a window of its own. */
  #rules(win: BrowserWindow, own: string): void {
    const ours = (url: string) => URL.canParse(url) && new URL(url).origin === own
    const outside = (url: string) => {
      if (/^https?:/.test(url) && !underTest) void shell.openExternal(url)
    }
    const c = win.webContents
    c.setWindowOpenHandler(({ url }) => {
      if (ours(url)) return { action: 'allow', overrideBrowserWindowOptions: { ...this.#options, show: true } }
      outside(url)
      return { action: 'deny' }
    })
    c.on('did-create-window', (plot) => this.#rules(plot, own))
    const stay = (e: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
      if (!e.isMainFrame || ours(e.url)) return
      e.preventDefault()
      outside(e.url)
    }
    c.on('will-navigate', stay).on('will-redirect', stay)
  }
  #load(win: BrowserWindow): void {
    const log = `${LOG_SCHEME}://file/${encodeURIComponent(basename(this.#path))}`
    win.loadURL(`${site}?file=${encodeURIComponent(log)}`).catch(async (e: unknown) => {
      // another log took its place meanwhile
      if ((e as { code?: string }).code === 'ERR_ABORTED' || win.isDestroyed()) return
      console.error(`The log viewer did not open: ${String(e)}`)
      if (underTest) return
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning', title: app.getName(), message: 'The log viewer is a website: it needs an internet connection.', buttons: ['Retry', 'Close'], defaultId: 0, cancelId: 1, noLink: true,
      })
      if (win.isDestroyed()) return
      if (response === 0) this.#load(win)
      else win.close()
    })
  }
}
