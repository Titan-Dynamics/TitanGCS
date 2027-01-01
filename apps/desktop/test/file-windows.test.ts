/** A window for a file opens in the folder where the person last chose one of its kind. */
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const dialog = vi.hoisted(() => ({ showOpenDialog: vi.fn(), showSaveDialog: vi.fn() }))
vi.mock('electron', () => ({ dialog }))
const { fileWindows } = await import('../src/main/file-windows.ts')

let dir: string, a: string, b: string
const kept = new Map<string, string | null>()
const settings = { get: (key: string) => kept.get(key) ?? undefined, set: (values: Record<string, string | null>) => { for (const [k, v] of Object.entries(values)) kept.set(k, v) } }
/** Made anew each time, as it is for another window and after a restart: what it knows is in the settings. */
const ask = () => fileWindows({} as BrowserWindow, settings)
/** Opens one, in which `chosen` is picked, and says where it opened. */
async function open(chosen: string[], where: { kind?: string; folder?: string }, properties: ('openFile' | 'openDirectory')[] = ['openFile']): Promise<unknown> {
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: !chosen.length, filePaths: chosen })
  expect(await ask().open({ properties }, where)).toEqual(chosen)
  return (dialog.showOpenDialog.mock.lastCall![1] as { defaultPath?: string }).defaultPath
}
async function save(chosen: string, where: { kind?: string; folder?: string }): Promise<unknown> {
  dialog.showSaveDialog.mockResolvedValueOnce({ canceled: !chosen, filePath: chosen })
  expect(await ask().save({}, 'new.param', where)).toBe(chosen || null)
  return (dialog.showSaveDialog.mock.lastCall![1] as { defaultPath?: string }).defaultPath
}
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tgcs-windows-'));
  [a, b] = [join(dir, 'a'), join(dir, 'b')]
  for (const f of [a, b]) await mkdir(f)
})
beforeEach(() => kept.clear())
afterAll(() => rm(dir, { recursive: true, force: true }))

it('opens where the last of its kind was chosen, each kind for itself', async () => {
  expect(await open([join(a, 'x.param')], { kind: 'params' })).toBeUndefined()
  expect(await open([join(b, 'fw.apj')], { kind: 'firmware' })).toBeUndefined()
  expect(await open([join(b, 'y.param')], { kind: 'params' })).toBe(a)
  expect(await open([], { kind: 'params' })).toBe(b)
  // one that was closed changes nothing
  expect(await open([], { kind: 'params' })).toBe(b)
})
it('has what is saved and what is opened in one place', async () => {
  expect(await save(join(a, 'x.param'), { kind: 'params' })).toBe('new.param')
  expect(await open([join(b, 'x.param')], { kind: 'params' })).toBe(a)
  expect(await save('', { kind: 'params' })).toBe(join(b, 'new.param'))
})
it('opens in the folder itself where a folder was chosen', async () => {
  await open([a], { kind: 'tiles' }, ['openDirectory'])
  expect(await open([], { kind: 'tiles' }, ['openDirectory'])).toBe(a)
})
it('opens in the one it is given, and in none that is gone', async () => {
  await open([join(a, 'x.param')], { kind: 'params' })
  expect(await open([], { kind: 'params', folder: b })).toBe(b)
  expect(await open([], { kind: 'params', folder: join(dir, 'gone') })).toBe(a)
  kept.set('Folder_params', join(dir, 'gone'))
  expect(await open([], { kind: 'params' })).toBeUndefined()
  expect(await save('', { kind: 'params' })).toBe('new.param')
})
