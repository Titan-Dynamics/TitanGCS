import { confirm, showMessage, toast, working } from '../components/index.ts'
import { services, useLinks } from '../stores/index.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { countText, say } from './vehicle-logs.ts'
import { chooseFolder, chooseLog, chooseLogs, fileName } from './open.tsx'
import { useAnalysis, useConvert } from './formats.ts'
import type { LogFormatName } from '@tgcs/core/api/services-logs.ts'

/** The Convert Logs window, at one of its formats. */
export function convertTo(to: LogFormatName, paths?: readonly string[]): void {
  useConvert.setState({ to, ...(paths ? { paths } : {}) })
  showWindow('log-convert')
}
/** Of the Logs tab's Tools: asks for logs, makes the files beside each, and says so under the list. */
export async function makeOf(title: string, to: readonly LogFormatName[], extensions: string[]): Promise<void> {
  const paths = await chooseLogs(title, [{ name: 'Logs', extensions }, { name: 'All files', extensions: ['*'] }])
  if (!paths.length) return
  const made = await working(title, async (w) => {
    const all = []
    for (const f of to) all.push(await services.call('logs.convert', { paths, to: f }, w))
    return all
  })
  if (!made) return
  const files = made.flatMap((m) => m.files), failed = made.flatMap((m) => m.failed)[0]
  if (failed) say(`Couldn't convert ${fileName(failed.path)}: ${failed.error}`, 'error')
  else say(files.length > 4 ? `Made ${files.length} files` : `Made ${files.map(fileName).join(', ')}`, 'done')
}
/** Asks for a log and checks it. */
export async function analyzeLog(): Promise<void> {
  const path = await chooseLog('Auto Analysis', [{ name: 'Dataflash logs', extensions: ['bin', 'log'] }])
  if (!path) return
  useAnalysis.setState({ path })
  showWindow('log-analysis')
}
/** TP's Re-sort All Logs: every log goes to the folder of its vehicle's type and system ID. */
export const sortAllLogs = (): Promise<void> => sort('Re-sort All Logs', 'the log folder')
/** TP's Sort TLogs: the same, in a folder that is picked. */
export async function sortFolder(): Promise<void> {
  const folder = await chooseFolder('Sort TLogs')
  if (folder) await sort('Sort TLogs', folder, folder)
}
/** how many of the logs left in place are named */
const SHOWN = 10
async function sort(title: string, where: string, folder?: string): Promise<void> {
  if (!(await confirm({ title, text: `Sort the logs in ${where} by vehicle? Empty logs are deleted.`, action: 'Sort' }))) return
  const exclude = Object.values(useLinks.getState().links).flatMap((l) => l.tlog ?? [])
  const sorted = await working(title, (w) => services.call('logs.sort', { recursive: true, exclude, ...(folder ? { folder } : {}) }, w))
  if (!sorted) return
  const { moved, deleted, skipped } = sorted
  const did = `${moved ? `${countText(moved, 'file')} moved` : skipped.length ? 'None moved' : 'None had to be moved'}${deleted ? `, ${countText(deleted, 'empty one')} deleted` : ''}`
  if (skipped.length === 0) return void toast({ tone: 'success', title: 'The logs are sorted', text: did })
  const more = skipped.length - SHOWN
  await showMessage(title, `${did}. ${countText(skipped.length, 'log')} left in place:\n${skipped.slice(0, SHOWN).map((s) => `${fileName(s.path)}: ${s.reason}`).join('\n')}${more > 0 ? `\nand ${more} more` : ''}`)
}
