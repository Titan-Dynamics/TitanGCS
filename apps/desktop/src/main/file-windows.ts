/** The system's windows for a file, each opened in the folder where the person last chose one of its kind. */
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { dialog, type BrowserWindow, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { within } from '@tgcs/core/util/time.ts'
import type { Settings } from './settings.ts'

/** Both as core's api/desktop.ts has them. */
interface Where { kind?: string | undefined; folder?: string | undefined }

/** One on a network that is gone can take half a minute to say so, and the window waits for it. */
const isFolder = (path: string): Promise<boolean> => within(stat(path).then((s) => s.isDirectory(), () => false), 1000, false)

export function fileWindows(win: BrowserWindow, settings: Pick<Settings, 'get' | 'set'>) {
  const key = (kind: string) => `Folder_${kind}`
  // Electron opens a window that is given no folder in Downloads, and takes the name of one that is gone for a file's
  const start = async ({ kind, folder }: Where): Promise<string | undefined> => {
    for (const path of [folder, kind && settings.get(key(kind))]) if (path && await isFolder(path)) return path
    return undefined
  }
  const keep = (kind: string | undefined, folder: string) => { if (kind) settings.set({ [key(kind)]: folder }) }
  return {
    /** The paths chosen; none where it was closed. */
    async open(options: OpenDialogOptions, where: Where): Promise<string[]> {
      const defaultPath = await start(where)
      const { filePaths } = await dialog.showOpenDialog(win, { ...options, ...(defaultPath && { defaultPath }) })
      if (filePaths[0]) keep(where.kind, options.properties?.includes('openDirectory') ? filePaths[0] : dirname(filePaths[0]))
      return filePaths
    },
    /** `name`: the one offered. Null where it was closed. */
    async save(options: SaveDialogOptions, name: string, where: Where): Promise<string | null> {
      const folder = await start(where)
      const { filePath } = await dialog.showSaveDialog(win, { ...options, defaultPath: folder ? join(folder, name) : name })
      if (!filePath) return null
      keep(where.kind, dirname(filePath))
      return filePath
    },
  }
}
