import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, extname } from 'node:path'
import { app, clipboard, dialog, shell, type BrowserWindow } from 'electron'
import { desktopMethods, type AppInfo, type DesktopEvents } from '@tgcs/core/api/desktop.ts'
import { serve, type Port, type Server } from '@tgcs/core/rpc/index.ts'
import { underTest } from './errors.ts'
import { readWithSidecars } from './files.ts'
import type { platformMethods } from '@tgcs/core/api/platform.ts'
import type { Handlers } from '@tgcs/core/rpc/index.ts'
import type { Launches } from './launch.ts'
import type { NativeParts } from './plugin-native.ts'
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
export function serveDesktop(port: Port, win: BrowserWindow, web: WebViews, settings: Settings, windows: Windows, log: AppLog, launches: Launches, platform: Handlers<typeof platformMethods>, natives: NativeParts): Server<DesktopEvents> {
  let chooseRadio: ((id: string) => void) | undefined
  // Electron tells of the list as it grows, each time with a new way to answer
  const onRadios = (e: Electron.Event, devices: Electron.BluetoothDevice[], answer: (id: string) => void) => {
    e.preventDefault()
    chooseRadio = answer
    server.emit('bluetooth', { devices: devices.map((d) => ({ id: d.deviceId, name: d.deviceName })) })
  }
  win.webContents.removeAllListeners('select-bluetooth-device').on('select-bluetooth-device', onRadios)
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
    'file.open': async ({ title, filters }) => {
      const { filePaths: [path] } = await dialog.showOpenDialog(win, { title, filters, properties: ['openFile'] })
      return path ? { name: basename(path), path, text: await readFile(path, 'utf8') } : null
    },
    'file.openFiles': async ({ title, filters, folder, multiple }) => {
      const { filePaths } = await dialog.showOpenDialog(win, { title, filters, ...(folder && { defaultPath: folder }), properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'] })
      return filePaths[0] ? { folder: dirname(filePaths[0]), files: await readWithSidecars(filePaths) } : null
    },
    'file.read': async ({ path }) => ({ name: basename(path), data: new Uint8Array(await readFile(path)) }),
    'file.save': async ({ title, name, filters, text, folder, byExtension, data }) => {
      const { filePath } = await dialog.showSaveDialog(win, { title, defaultPath: folder ? join(folder, name) : name, filters })
      if (!filePath) return null
      await writeFile(filePath, data ?? byExtension?.[extname(filePath).slice(1).toLowerCase()] ?? text)
      return { path: filePath }
    },
    'file.choosePath': async ({ title, filters, directory, save, folder }) => {
      if (save !== undefined) return (await dialog.showSaveDialog(win, { title, filters, defaultPath: folder ? join(folder, save) : save })).filePath || null
      const { filePaths: [path] } = await dialog.showOpenDialog(win, { title, filters, ...(folder && { defaultPath: folder }), properties: [directory ? 'openDirectory' : 'openFile'] })
      return path ?? null
    },
    'file.choosePaths': async ({ title, filters, folder }) =>
      (await dialog.showOpenDialog(win, { title, filters, ...(folder && { defaultPath: folder }), properties: ['openFile', 'multiSelections'] })).filePaths,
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
    'plugins.nativeStart': ({ id }) => natives.start(id),
    'plugins.nativeSend': ({ id, data }) => { natives.send(id, data) },
    'plugins.nativeStop': ({ id }) => natives.stop(id),
    'plugins.openData': async ({ id }) => {
      const path = natives.dataOf(id)
      await mkdir(path, { recursive: true })
      const failed = await shell.openPath(path)
      if (failed) throw new Error(failed)
    },
  })
  const offNative = natives.on((e) => { server.emit('pluginNative', e) })
  web.page((event, data) => server.emit(event, data))
  const off = onThemes(() => server.emit('themes', {}))
  return {
    ...server,
    close: () => {
      off()
      offNative()
      server.close()
    },
  }
}
