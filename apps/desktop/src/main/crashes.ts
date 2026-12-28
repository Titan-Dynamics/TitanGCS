import { dialog, type BrowserWindow } from 'electron'
import { underTest } from './errors.ts'
import type { AppLog } from './logging.ts'

/** As often in a minute a page that crashed is loaded again without a question: one that crashes as it starts would do so for ever. */
const TIMES = 3, WITHIN_MS = 60_000

/**
 * A window whose page crashed, or hangs, is of no use to somebody who flies: Electron leaves it blank. The links and the vehicles are in the
 * link host and go on, so the page is loaded again, and shows them as they are by then. `gone`: what main had for the page that is no more.
 */
export function recover(win: BrowserWindow, name: string, log: Pick<AppLog, 'write'>, o: { gone(): void; load(): void }): void {
  let crashes: number[] = [], asking: AbortController | undefined
  const ask = (message: string, buttons: [string, string], act: (first: boolean) => void) => {
    // a test has nobody to answer
    if (asking || underTest) return
    const mine = (asking = new AbortController())
    dialog.showMessageBox(win, { type: 'warning', title: 'TitanGCS', message, buttons, defaultId: 0, cancelId: 0, noLink: true, signal: mine.signal })
      .then(({ response }) => { if (!mine.signal.aborted && !win.isDestroyed()) act(response === 0) }).catch(console.error)
      .finally(() => { if (asking === mine) asking = undefined })
  }
  const answered = () => {
    asking?.abort()
    asking = undefined
  }
  win.webContents.on('render-process-gone', (_e, { reason, exitCode }) => {
    if (reason === 'clean-exit' || win.isDestroyed()) return
    log.write('main', 'error', `The page of ${name} ended: ${reason}, code ${exitCode}`)
    answered()
    o.gone()
    const now = Date.now()
    crashes = [...crashes.filter((t) => now - t < WITHIN_MS), now]
    if (crashes.length <= TIMES) return o.load()
    ask('This window keeps crashing.', ['Reload', 'Close'], (reload) => {
      crashes = []
      if (reload) o.load()
      else win.destroy()
    })
  })
  win.on('unresponsive', () => {
    log.write('main', 'warning', `The page of ${name} does not answer`)
    // ended, it is loaded again as one that crashed
    ask('This window is not responding.', ['Wait', 'Reload'], (wait) => { if (!wait) win.webContents.forcefullyCrashRenderer() })
  })
  win.on('responsive', answered)
}
