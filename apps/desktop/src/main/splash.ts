import { app, BrowserWindow } from 'electron'
import logo from '../../renderer/splash-logo.webp'
import parts1 from '../../renderer/splash-parts-1.webp'
import parts2 from '../../renderer/splash-parts-2.webp'
import parts3 from '../../renderer/splash-parts-3.webp'
import { underTest } from './errors.ts'
import type { Splash } from './start-update.ts'
import { HIGH, updatePage, WIDE } from './update-page.ts'

export function openSplash(): Splash & { close(): void } {
  const skipped = new AbortController()
  const win = new BrowserWindow({
    width: WIDE, height: HIGH, frame: false, resizable: false, maximizable: false, fullscreenable: false, center: true, show: false, title: 'TitanGCS', backgroundColor: '#000000',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'splash' },
  })
  if (!underTest) win.once('ready-to-show', () => {
    win.show()
    if (process.platform !== 'win32') return
    // Windows opens it behind the others when the person has clicked elsewhere since, and it is not seen: to the front, and then as any other
    win.setAlwaysOnTop(true)
    win.setAlwaysOnTop(false)
  })
  // it stays while the new version is put in place, but not in the way of quitting, which is how that ends: a window that can't be closed holds it up
  let installing = false
  app.once('before-quit', () => { installing = false })
  win.on('close', (e) => { if (installing) e.preventDefault() })
  win.on('closed', () => skipped.abort())
  const there = win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(updatePage([parts1, parts2, parts3, logo]))}`)
  return {
    skipped: skipped.signal,
    say(o) {
      if (win.isDestroyed()) return
      installing = !o.skip
      // Windows' installer goes on with a window like this one, whose film begins with the picture at rest
      const rest = installing && process.platform === 'win32'
      there.then(() => (win.isDestroyed() ? undefined : win.webContents.executeJavaScript(`say(${JSON.stringify({ ...o, rest })})`))).catch(() => undefined) // closed meanwhile
    },
    close: () => { if (!win.isDestroyed()) win.destroy() },
  }
}
