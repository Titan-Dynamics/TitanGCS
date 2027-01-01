/** The browser's windows for choosing files, and what is chosen as a path that the workers can open too. */
import { native } from '@tgcs/ui/connection/native-radio.ts'
import { mount, type Picked } from './files.ts'

export interface Filter { name: string; extensions: readonly string[] }
interface PickerType { description: string; accept: Record<string, string[]> }
type Handle = FileSystemFileHandle
// not in TypeScript's DOM library
interface Pickers {
  showOpenFilePicker(o: { multiple: boolean; types?: PickerType[]; id?: string }): Promise<Handle[]>
  showSaveFilePicker(o: { suggestedName: string; types?: PickerType[]; id?: string }): Promise<Handle>
  showDirectoryPicker(o: { mode: 'readwrite'; id?: string }): Promise<FileSystemDirectoryHandle>
}
/** not Android's web view's, which has them in some versions, where they fail */
const pickers = native() ? {} : window as unknown as Partial<Pickers>

/** The browser takes letters, digits and a few signs, 16 of them at most. One for any file is the browser's own "All files". */
export function typesOf(filters: readonly Filter[]): PickerType[] {
  return filters.flatMap(({ name, extensions }) => {
    const ends = [...new Set(extensions.map((e) => `.${e.toLowerCase()}`))].filter((e) => /^\.[a-z0-9+._-]{1,15}$/.test(e))
    return ends.length ? [{ description: name, accept: { 'application/octet-stream': ends } }] : []
  })
}
/** The browser opens a window in the folder last chosen in one of the same id: letters, digits, _ and -, 32 of them at most. `kind`: core's api/desktop.ts. */
export const idOf = (kind: string | undefined): { id?: string } => (kind ? { id: kind.replace(/\W+/g, '_').slice(0, 32) } : {})
const canceled = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError'
async function orNull<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work
  } catch (e) {
    if (canceled(e)) return null
    throw e
  }
}

/** Where the browser has no such window (Firefox, Safari): a plain file input. Android's for any file: it knows no such endings, and with those alone Capacitor's window crashes the app. */
function byInput(filters: readonly Filter[], multiple: boolean): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    Object.assign(input, { type: 'file', multiple, accept: native() ? '' : typesOf(filters).flatMap((t) => Object.values(t.accept).flat()).join() })
    input.onchange = () => resolve([...(input.files ?? [])])
    input.oncancel = () => resolve(null)
    input.click()
  })
}
export const pickFiles = async (filters: readonly Filter[], multiple: boolean, kind?: string): Promise<(Handle | File)[] | null> =>
  pickers.showOpenFilePicker ? orNull(pickers.showOpenFilePicker({ multiple, types: typesOf(filters), ...idOf(kind) })) : byInput(filters, multiple)
export async function pickFolder(kind?: string): Promise<FileSystemDirectoryHandle | null> {
  if (!pickers.showDirectoryPicker) throw new Error('This browser can’t open a folder. Use Chrome or Edge, or the desktop app.')
  return orNull(pickers.showDirectoryPicker({ mode: 'readwrite', ...idOf(kind) }))
}
/** Null when it was canceled; undefined when there can be no such window: an old browser, or too long since the person pressed something. */
export async function pickSave(name: string, filters: readonly Filter[], kind?: string): Promise<Handle | null | undefined> {
  if (!pickers.showSaveFilePicker) return undefined
  try {
    return await orNull(pickers.showSaveFilePicker({ suggestedName: name, types: typesOf(filters), ...idOf(kind) }))
  } catch (e) {
    if (e instanceof DOMException && e.name === 'SecurityError') return undefined
    throw e
  }
}
/** Into the browser's own folder for downloads; the Android app asks where to. Its name there, or null where it was not wanted. */
export async function download(name: string, dataFor: (as: string) => Blob): Promise<string | null> {
  const app = native()
  if (app) return app.save(name, dataFor)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(dataFor(name))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  return name
}

/** Gives picked files a path. The workers know of it before anybody is told it. */
export class Mounts {
  readonly #tell: (id: string, entries: [string, Picked][]) => Promise<unknown>
  constructor(tell: (id: string, entries: [string, Picked][]) => Promise<unknown>) { this.#tell = tell }
  async add(all: readonly Picked[]): Promise<{ folder: string; paths: string[] }> {
    const id = crypto.randomUUID().slice(0, 8)
    const entries = all.map((h): [string, Picked] => [h.name, h])
    mount(id, entries)
    await this.#tell(id, entries)
    return { folder: `/picked/${id}`, paths: entries.map(([name]) => `/picked/${id}/${name}`) }
  }
}
