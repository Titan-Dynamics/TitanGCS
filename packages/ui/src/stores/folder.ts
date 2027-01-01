import { can } from './browser.ts'
import { desktop } from './clients.ts'

/** The folder that downloads go to, chosen by the person, or null. Where none can be chosen it is the app's own for logs, which `shell.showItem` shows. */
export const folderFor = async (title: string): Promise<string | null> =>
  can.folders ? desktop.call('file.choosePath', { title, directory: true, filters: [] }) : (await desktop.call('app.info', {})).logDir
