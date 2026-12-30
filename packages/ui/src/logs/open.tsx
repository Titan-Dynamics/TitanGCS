import { Suspense } from 'react'
import { lazy } from '../components/lazy.ts'
import { Dialog, showError } from '../components/index.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { inBrowser } from '../stores/browser.ts'
import { desktop, readSetting, writeSetting } from '../stores/index.ts'
import { closeWindow, showNode } from '../windows/WindowHost.tsx'

const LogBrowse = lazy(() => import('./LogBrowse.tsx'))
export const LOG_FILTERS = [{ name: 'Logs', extensions: ['bin', 'log', 'tlog', 'ulg'] }, { name: 'All files', extensions: ['*'] }]
/** the folder the last log came from, and the last that View Log opened */
const FOLDER = 'LogBrowse_folder', VIEWED = 'FlightData_ViewLogFolder'
export const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path
const folderOf = (path: string): string => path.slice(0, path.length - fileName(path).length - 1)

/** Asks for a log; undefined when none was chosen. */
export async function chooseLog(title: string, filters = LOG_FILTERS, kept = FOLDER): Promise<string | undefined> {
  try {
    const folder = readSetting(kept, '') || (await desktop.call('app.info', {})).logDir
    const path = await desktop.call('file.choosePath', { title, directory: false, filters, ...(folder ? { folder } : {}) })
    if (path) writeSetting(kept, folderOf(path))
    return path ?? undefined
  } catch (e) {
    await showError(title, e)
    return undefined
  }
}
/** Asks for logs, as many as are wanted. */
export async function chooseLogs(title: string, filters = LOG_FILTERS): Promise<string[]> {
  try {
    const folder = readSetting(FOLDER, '') || (await desktop.call('app.info', {})).logDir
    const paths = await desktop.call('file.choosePaths', { title, filters, ...(folder ? { folder } : {}) })
    if (paths[0]) writeSetting(FOLDER, folderOf(paths[0]))
    return paths
  } catch (e) {
    await showError(title, e)
    return []
  }
}
export async function chooseFolder(title: string): Promise<string | null> {
  return desktop.call('file.choosePath', { title, directory: true, filters: [] }).catch(async (e: unknown) => {
    await showError(title, e)
    return null
  })
}
export const showInFolder = (path: string): void => void desktop.call('shell.showItem', { path }).catch((e: unknown) => showError('Open Log Folder', e))

/** Opens the log browser on a log, each in a window of its own; `id` for one that is opened again. */
export function browseLog(path: string, id = `logbrowse ${Date.now()} ${Math.random()}`): void {
  showNode(id, (step) => (
    <Dialog title="Log Browse" width="min(1500px, calc(100vw - 120px))" modal={false} step={step} onClose={() => closeWindow(id)}>
      <ErrorBoundary name="Log Browse"><Suspense fallback={null}><LogBrowse path={path} /></Suspense></ErrorBoundary>
    </Dialog>
  ), { icon: 'file', name: path.split(/[\\/]/).at(-1) ?? path, data: path })
}
/**
 * Opens a log in the UAV Log Viewer, a website, in a window of its own (main/log-viewer.ts). It does not read text logs and ULogs, and a
 * browser has no file to give it: those open in the log browser.
 */
export function openLog(path: string): void {
  if (inBrowser || /\.(log|ulg)$/i.test(path)) return browseLog(path)
  desktop.call('window.logViewer', { path }).catch((e: unknown) => showError('View Log', e))
}
/** View Log: asks for a log and opens it. */
export async function viewLog(): Promise<void> {
  const path = await chooseLog('View Log', inBrowser ? LOG_FILTERS : [{ name: 'Logs', extensions: ['bin', 'tlog'] }, { name: 'All files', extensions: ['*'] }], VIEWED)
  if (path) openLog(path)
}
/** Review Log [Legacy]: the same, in the log browser. */
export async function reviewLog(): Promise<void> {
  const path = await chooseLog('Review Log')
  if (path) browseLog(path)
}
