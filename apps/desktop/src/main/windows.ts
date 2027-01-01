import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, MessageChannelMain, ipcMain, nativeTheme, screen, type BrowserWindowConstructorOptions, type Rectangle } from 'electron'
import type { DesktopEvents } from '@tgcs/core/api/desktop.ts'
import type { Server } from '@tgcs/core/rpc/index.ts'
import { portOf } from '../shared/ports.ts'
import { underTest } from './errors.ts'
import { recover } from './crashes.ts'
import { serveDesktop } from './desktop.ts'
import type { Host, HostName } from './hosts.ts'
import type { platformMethods } from '@tgcs/core/api/platform.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { Flashing } from './flashing.ts'
import type { Launches } from './launch.ts'
import { LogViewer } from './log-viewer.ts'
import { platformHandlers } from './platform.ts'
import type { AppLog } from './logging.ts'
import { origin } from './protocols.ts'
import type { Settings } from './settings.ts'
import { title } from './version.ts'
import { WebViews } from './web-view.ts'

const onScreen = (x: number, y: number): boolean => screen.getAllDisplays().some(({ workArea: a }) => x >= a.x && y >= a.y && x < a.x + a.width && y < a.y + a.height)

/**
 * Windows draws the main window's minimize, maximize and close buttons, with its snap layouts, over the end of the page's top
 * bar, as high as that is (Shell.css .top) and without a ground of their own. The other systems' windows, and the pop-outs,
 * have the title bar of their system.
 */
const ownTitleBar = process.platform === 'win32'
/** The theme's ground and text, as the page last had them (ui/src/stores/themes.ts); the default theme's at the first start. */
export function colors(settings: Settings): { ground: string; text: string } {
  const [ground, text] = /^(#[\da-f]{6}) (#[\da-f]{6})$/i.exec(settings.get('ui_colors') ?? '')?.slice(1) ?? []
  return ground && text ? { ground, text } : nativeTheme.shouldUseDarkColors ? { ground: '#101112', text: '#FFFFFF' } : { ground: '#D9DDE1', text: '#0B0E12' }
}
/** the window's while the splash screen is there */
const BLACK = '#000000'
const buttons = (settings: Settings) => ({ color: '#00000000', symbolColor: colors(settings).text, height: 40 })

/** The size asked for. Without a title bar of the system a window is made some pixels larger where the screen is scaled, 4 with each start at 150%. */
function sized(win: BrowserWindow, width: number, height: number): void {
  win.setBounds({ width, height })
  const got = win.getBounds()
  if (got.width !== width || got.height !== height) win.setBounds({ width: 2 * width - got.width, height: 2 * height - got.height })
}

/**
 * The app's icon for a window's title bar and the taskbar. Packaged, the program's own is every window's already; run from source
 * (`pnpm dev`) a window would have Electron's.
 */
const icon = app.isPackaged ? undefined : ['..', '../..'].map((up) => join(import.meta.dirname, up, 'resources', process.platform === 'win32' ? 'icon.ico' : 'icon.png')).find((f) => existsSync(f))

/**
 * Where the tests' windows are on Windows, which gives one that is not shown 2 frames a second, so that a press takes two seconds to
 * be answered: shown, far outside of every screen, in no list of windows, and never with the focus. Elsewhere one that is not
 * shown is drawn as any other.
 */
const away = underTest && process.platform === 'win32' ? { x: -20_000, y: -20_000, type: 'toolbar', focusable: false, skipTaskbar: true } : undefined

interface Given { view: string; title: string }
/** A window whose page is there and shows nothing yet. `query` is its page's, for when it is loaded again; `give` says what it is to show. */
interface Spare { win: BrowserWindow; query: Record<string, string>; give(what: Given): void }
/** How long after the main window's page, or after the one before, the next spare is made: not while those still load. */
const SPARE_AFTER = 4000
/** A test counts the windows: only one that is about the spare has it. */
const spares = !underTest || process.env['TGCS_SPARE'] !== undefined

export class Windows {
  readonly #settings: Settings
  readonly #log: AppLog
  readonly #launches: Launches
  readonly #platform: Handlers<typeof platformMethods>
  readonly #hosts = new Map<HostName, Host>()
  /** the windows whose page has asked for its ports, with what main serves each */
  readonly #served = new Map<BrowserWindow, Server<DesktopEvents>>()
  readonly #web = new Map<BrowserWindow, WebViews>()
  readonly #popOuts = new Map<string, BrowserWindow>()
  #main: BrowserWindow | undefined
  /** The next window of its own, ready before it is asked for: its page takes a second and more to load. */
  #spare: Spare | undefined
  readonly #given = new WeakMap<BrowserWindow, Promise<Given>>()
  readonly #viewer = new LogViewer({ ...away, ...(icon && { icon }) })

  readonly flashing: Flashing

  constructor(settings: Settings, log: AppLog, launches: Launches, flashing: Flashing) {
    this.flashing = flashing
    this.#launches = launches
    this.#platform = platformHandlers(settings, flashing)
    launches.onAdd = () => {
      if (this.#main) this.#served.get(this.#main)?.emit('launch', {})
    }
    this.#settings = settings
    this.#log = log
    log.onLine((line) => {
      for (const s of this.#served.values()) s.emit('log', line)
    })
    settings.onChange((changed) => {
      for (const s of this.#served.values()) s.emit('settings', changed)
    })
    ipcMain.on('tgcs:ready', (e) => {
      const win = BrowserWindow.fromWebContents(e.sender)
      if (!win || e.senderFrame !== e.sender.mainFrame || !e.senderFrame.url.startsWith(`${origin}/`)) return
      this.#connect(win)
    })
  }

  setHosts(hosts: Host[]): void {
    for (const h of hosts) this.#hosts.set(h.name, h)
  }
  hostDown(name: HostName): void {
    for (const win of this.#served.keys()) win.webContents.send('tgcs:down', { name })
  }
  hostRestarted(name: HostName): void {
    for (const win of this.#served.keys()) if (win !== this.#spare?.win) this.#connectHost(win, name, true)
  }

  #connect(win: BrowserWindow): void {
    this.#served.get(win)?.close()
    const { port1, port2 } = new MessageChannelMain()
    this.#served.set(win, serveDesktop(portOf(port2), win, this.#web.get(win)!, this.#settings, this, this.#log, this.#launches, this.#platform))
    win.webContents.postMessage('tgcs:port', { name: 'desktop' }, [port1])
    // one that shows nothing yet needs nothing of the vehicles
    if (win !== this.#spare?.win) this.#connectHosts(win)
  }
  #connectHosts(win: BrowserWindow): void {
    for (const name of this.#hosts.keys()) this.#connectHost(win, name, false)
  }
  #connectHost(win: BrowserWindow, name: HostName, restarted: boolean): void {
    const host = this.#hosts.get(name)
    if (!host?.running) return // its restart will connect the window
    const { port1, port2 } = new MessageChannelMain()
    host.connect(port2)
    win.webContents.postMessage('tgcs:port', { name, restarted }, [port1])
  }

  #create(query: Record<string, string>, bounds: Partial<Rectangle>, title: string, bar: BrowserWindowConstructorOptions = {}, splash = false): BrowserWindow {
    const win = new BrowserWindow({
      ...bounds, ...bar, ...away, title, show: false, ...(icon && { icon }),
      minWidth: 'view' in query ? 320 : 800, minHeight: 'view' in query ? 240 : 600,
      backgroundColor: splash ? BLACK : colors(this.#settings).ground,
      webPreferences: {
        preload: join(import.meta.dirname, 'preload.cjs'),
        contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false,
        // warnings and the link's display go on while another window covers this one
        backgroundThrottling: false,
      },
    })
    win.webContents.on('console-message', ({ level, message, sourceId, lineNumber }) =>
      this.#log.write(query['view'] || 'window', level === 'error' || level === 'warning' ? level : 'info', `${message}${level === 'error' && sourceId ? ` (${sourceId}:${lineNumber})` : ''}`))
    // the main one is there from the start (openMain)
    if (!underTest && query['view']) win.once('ready-to-show', () => win.show())
    else if (away) win.once('ready-to-show', () => win.showInactive())
    const web = new WebViews(win)
    this.#web.set(win, web)
    const gone = () => {
      web.close()
      this.#served.get(win)?.close()
      this.#served.delete(win)
    }
    recover(win, query['view'] ?? 'the main window', this.#log, { gone, load: () => this.#load(win, query) })
    win.on('closed', () => {
      gone()
      this.#web.delete(win)
    })
    return win
  }
  #load(win: BrowserWindow, query: Record<string, string>, hash = ''): void {
    const page = new URL(`${origin}/`)
    for (const [k, v] of Object.entries(query)) page.searchParams.set(k, v)
    page.hash = hash
    // one that crashes meanwhile is loaded again (recover), and one that is closed is not missed
    win.loadURL(page.href).catch((e: unknown) => this.#log.write('main', 'error', `The page was not loaded: ${String(e)}`))
  }

  /** Maximized the first time, then as it was left, where a screen still shows that. It is there at once, and its page comes with what this returns. */
  openMain(query: Record<string, string>): () => void {
    const s = this.#settings
    const [x, y] = [s.int('MainLocX'), s.int('MainLocY')]
    const [width, height] = [s.int('MainWidth') ?? 1440, s.int('MainHeight') ?? 900]
    // all black while the splash screen is there (renderer/splash.ts), its buttons too; the theme's as the page leaves #splash
    let splash = s.bool('show_splash', !underTest)
    const win = this.#create(query, { width, height, ...(x !== undefined && y !== undefined && onScreen(x, y) ? { x, y } : {}) }, title(), ownTitleBar ? { titleBarStyle: 'hidden', titleBarOverlay: { ...buttons(s), ...(splash && { symbolColor: BLACK }) } } : {}, splash)
    const dress = () => {
      if (ownTitleBar) win.setTitleBarOverlay(buttons(s))
      win.setBackgroundColor(colors(s).ground)
    }
    if (splash) {
      const end = () => {
        clearTimeout(late)
        splash = false
        if (!win.isDestroyed()) dress()
      }
      // as long as splash.css has it where the interface never comes
      const late = setTimeout(end, 15_000)
      win.webContents.once('did-navigate-in-page', end)
      win.once('closed', () => clearTimeout(late))
    }
    if (ownTitleBar) {
      sized(win, width, height)
      const stop = s.onChange((changed) => {
        if ('ui_colors' in changed && !splash) dress()
      })
      win.on('closed', stop)
      // a right click on the page's top bar is the page's, which has a menu there (TopBar.tsx): Windows has its own for a title bar, still there by Alt+Space
      win.on('system-context-menu', (e) => e.preventDefault())
    }
    // the page's own title is the name alone
    win.on('page-title-updated', (e) => e.preventDefault())
    // maximizing shows a window
    if (!underTest) {
      if ((s.get('MainMaximised') ?? 'Maximized') === 'Maximized') win.maximize()
      else win.show()
    }
    win.on('close', (e) => {
      if (!this.flashing.allows(win, () => win.close())) return e.preventDefault()
      const b = win.getNormalBounds()
      s.set({
        MainWidth: String(b.width), MainHeight: String(b.height), MainLocX: String(b.x), MainLocY: String(b.y),
        MainMaximised: win.isMaximized() || win.isFullScreen() ? 'Maximized' : 'Normal',
      })
    })
    win.on('closed', () => {
      this.#main = undefined
      // destroy() would not tell where they were
      for (const w of this.#popOuts.values()) w.close()
      this.#viewer.close()
      this.#spare?.win.destroy()
    })
    // a page that writes to a board holds on when it is reloaded, or closed; that is let go once the person insisted
    win.webContents.on('will-prevent-unload', (e) => {
      if (this.flashing.allows(win, () => win.webContents.reload())) e.preventDefault()
    })
    // Windows is shutting down
    win.on('query-session-end', (e) => {
      if (!this.flashing.allows(win, () => app.quit())) e.preventDefault()
    })
    this.#main = win
    win.webContents.once('did-finish-load', () => this.#makeSpare())
    const hash = splash ? 'splash' : ''
    return () => this.#load(win, query, hash)
  }

  /** One of the app's windows, asked for from a window of its own, is shown by the main window's page. */
  showInMain(id: string): void {
    if (this.#main) this.#served.get(this.#main)?.emit('show', { window: id })
    this.focusMain()
  }

  focusMain(): void {
    if (underTest) return
    if (this.#main?.isMinimized()) this.#main.restore()
    this.#main?.focus()
  }

  popOut(view: string, title: string, width: number, height: number, onTop = false): void {
    const open = this.#popOuts.get(view)
    if (open) return underTest ? undefined : open.focus()
    // where it was left, if a screen still shows that
    const key = `popout_${view}`
    const [x, y, w, h] = (/^-?\d+(,-?\d+){3}$/.exec(this.#settings.get(key) ?? '')?.[0].split(',').map(Number) ?? []) as (number | undefined)[]
    const kept = x !== undefined && y !== undefined && w !== undefined && h !== undefined && w > 0 && h > 0
    const size = kept ? { width: w, height: h } : { width: Math.round(width), height: Math.round(height) }
    const win = this.#take({ view, title }, { ...(kept && onScreen(x, y) ? { x, y } : this.#middle(size)), ...size })
    if (onTop) win.setAlwaysOnTop(true)
    this.#popOuts.set(view, win)
    win.on('close', () => {
      const b = win.getNormalBounds()
      this.#settings.set({ [key]: [b.x, b.y, b.width, b.height].join() })
    })
    win.on('closed', () => this.#popOuts.delete(view))
  }
  /** Where a window of that size is in the middle of the screen the app is on. */
  #middle({ width, height }: { width: number; height: number }): { x: number; y: number } | undefined {
    if (!this.#main) return
    const a = screen.getDisplayMatching(this.#main.getBounds()).workArea
    return { x: a.x + Math.max(0, Math.round((a.width - width) / 2)), y: a.y + Math.max(0, Math.round((a.height - height) / 2)) }
  }
  /** The spare, which is there at once, or a new window where there is none. */
  #take(what: Given, bounds: Partial<Rectangle>): BrowserWindow {
    const spare = this.#spare
    if (!spare) {
      const win = this.#create({ ...what }, bounds, what.title)
      this.#load(win, { ...what })
      return win
    }
    this.#spare = undefined
    const { win } = spare
    Object.assign(spare.query, what)
    if (!away) win.setBounds(bounds)
    win.setTitle(what.title)
    win.setBackgroundColor(colors(this.#settings).ground)
    // one whose page is still loading is connected as it asks for its ports
    if (this.#served.has(win)) this.#connectHosts(win)
    spare.give(what)
    if (!underTest) win.show()
    this.#makeSpare()
    return win
  }
  #makeSpare(): void {
    if (spares) setTimeout(() => {
      if (this.#spare || !this.#main) return
      const query = { view: '' }
      const win = this.#create(query, { width: 640, height: 480 }, title())
      let give: Spare['give'] = () => undefined
      this.#given.set(win, new Promise((done) => { give = done }))
      this.#spare = { win, query, give }
      win.on('closed', () => { if (this.#spare?.win === win) this.#spare = undefined })
      this.#load(win, query)
    }, SPARE_AFTER)
  }
  /** What the page of a spare is to show, once something is asked for. */
  given(win: BrowserWindow): Promise<Given> {
    return this.#given.get(win) ?? Promise.reject(new Error('This window was not made ready'))
  }

  async viewLog(path: string | undefined, css: string, from: BrowserWindow): Promise<void> {
    this.#viewer.dress(css, colors(this.#settings).ground)
    if (path !== undefined) await this.#viewer.show(path, from)
  }
}
