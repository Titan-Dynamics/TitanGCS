import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, extname } from 'node:path'
import { app, clipboard, shell, type BrowserWindow } from 'electron'
import { desktopMethods, type AppInfo, type DesktopEvents } from '@tgcs/core/api/desktop.ts'
import { serve, type Port, type Server } from '@tgcs/core/rpc/index.ts'
import { underTest } from './errors.ts'
import { fileWindows } from './file-windows.ts'
import { readWithSidecars } from './files.ts'
import type { platformMethods } from '@tgcs/core/api/platform.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { Launches } from './launch.ts'
import type { AppLog } from './logging.ts'
import type { Settings } from './settings.ts'
import { onThemes, prepareThemes, readOwnThemes, watchThemes } from './themes.ts'
import { showTouchBar } from './touch-bar.ts'
import { version } from './version.ts'
import type { WebViews } from './web-view.ts'
import type { Windows } from './windows.ts'

/** The folders TP has (Settings.GetUserDataDirectory, GetDefaultLogDir), under this app's own name. */
export function folders(): { dataDir: string; logDir: string } {
  const dataDir = join(app.getPath('documents'), 'TitanGCS')
  return { dataDir, logDir: join(dataDir, 'logs') }
}

/** A file that comes with a build of the app, beside it. */
export const besideApp = (name: string): string => join(dirname(app.getPath('exe')), name)

/** What main does for one window's page, until it is closed or loaded again. */
export function serveDesktop(port: Port, win: BrowserWindow, web: WebViews, settings: Settings, windows: Windows, log: AppLog, launches: Launches, platform: Handlers<typeof platformMethods>): Server<DesktopEvents> {
  let chooseRadio: ((id: string) => void) | undefined
  // Electron tells of the list as it grows, each time with a new way to answer
  const onRadios = (e: Electron.Event, devices: Electron.BluetoothDevice[], answer: (id: string) => void) => {
    e.preventDefault()
    chooseRadio = answer
    server.emit('bluetooth', { devices: devices.map((d) => ({ id: d.deviceId, name: d.deviceName })) })
  }
  win.webContents.removeAllListeners('select-bluetooth-device').on('select-bluetooth-device', onRadios)
  const ask = fileWindows(win, settings)
  const server = serve<typeof desktopMethods, DesktopEvents>(port, desktopMethods, {
    ...web.handlers,
    'bluetooth.choose': ({ id }) => {
      chooseRadio?.(id ?? '')
      chooseRadio = undefined
    },
    'app.info': () => {
      return { version: version(), platform: process.platform as AppInfo['platform'], runtime: `Electron ${process.versions.electron}`, ...(underTest && { test: true }), ...folders() }
    },
    ...platform,
    'app.takeLaunches': () => launches.take(),
    'settings.all': () => settings.all(),
    'settings.set': ({ values }) => settings.set(values),
    'profiles.list': () => ({ names: settings.profiles(), current: settings.profile }),
    'profiles.save': ({ name }) => settings.saveAs(name),
    'profiles.load': ({ name }) => settings.load(name),
    'settings.reset': () => {
      windows.flashing.refuse()
      settings.reset()
      // a test would leave the new one running
      if (underTest) return
      app.relaunch()
      app.quit()
    },
    'themes.list': () => {
      const folder = join(folders().dataDir, 'themes')
      watchThemes(folder)
      return readOwnThemes(folder)
    },
    'log.recent': () => [...log.lines],
    'file.open': async ({ title, filters, ...where }) => {
      const [path] = await ask.open({ title, filters, properties: ['openFile'] }, where)
      return path ? { name: basename(path), path, text: await readFile(path, 'utf8') } : null
    },
    'file.openFiles': async ({ title, filters, multiple, ...where }) => {
      const paths = await ask.open({ title, filters, properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'] }, where)
      return paths[0] ? { folder: dirname(paths[0]), files: await readWithSidecars(paths) } : null
    },
    'file.read': async ({ path }) => ({ name: basename(path), data: new Uint8Array(await readFile(path)) }),
    'file.save': async ({ title, name, filters, text, byExtension, data, ...where }) => {
      const path = await ask.save({ title, filters }, name, where)
      if (path === null) return null
      await writeFile(path, data ?? byExtension?.[extname(path).slice(1).toLowerCase()] ?? text)
      return { path }
    },
    'file.choosePath': async ({ title, filters, directory, save, ...where }) => {
      if (save !== undefined) return ask.save({ title, filters }, save, where)
      const [path] = await ask.open({ title, filters, properties: [directory ? 'openDirectory' : 'openFile'] }, where)
      return path ?? null
    },
    'file.choosePaths': ({ title, filters, ...where }) => ask.open({ title, filters, properties: ['openFile', 'multiSelections'] }, where),
    'window.popOut': ({ view, title, width, height, onTop }) => windows.popOut(view, title, width, height, onTop),
    'window.inMain': ({ id }) => windows.showInMain(id),
    'window.view': () => windows.given(win),
    'window.logViewer': ({ path, css }) => windows.viewLog(path, css, win),
    'window.fullScreen': ({ on }) => {
      const next = on ?? !win.isFullScreen()
      win.setFullScreen(next)
      return next
    },
    'window.touchBar': (state) => showTouchBar(win, state, (action) => server.emit('touchBar', action)),
    'shell.openExternal': ({ url }) => shell.openExternal(url),
    'shell.showItem': ({ path }) => shell.showItemInFolder(path),
    'shell.openDataFolder': async ({ folder }) => {
      const path = join(folders().dataDir, folder)
      if (folder === 'themes') await prepareThemes(path)
      else await mkdir(path, { recursive: true })
      const failed = await shell.openPath(path)
      if (failed) throw new Error(failed)
    },
    'clipboard.write': ({ text }) => clipboard.writeText(text),
  })
  web.page((event, data) => server.emit(event, data))
  const off = onThemes(() => server.emit('themes', {}))
  return {
    ...server,
    close: () => {
      off()
      server.close()
    },
  }
}
