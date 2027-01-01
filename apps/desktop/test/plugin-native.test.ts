/** The native parts of plugins as main runs them, with a made-up process in place of Electron's. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginNativeEvent } from '@tgcs/core/api/plugins.ts'
import { NativeParts, nativeFile, type FromNative, type NativeChild, type ToNative } from '../src/main/plugin-native.ts'

interface Fake extends NativeChild { o: { id: string; file: string; data: string }; got: ToNative[]; say(m: FromNative): void; print(text: string, error?: boolean): void; exit(code: number | null): void; killed: boolean }
let dir: string, forked: Fake[], events: PluginNativeEvent[], parts: NativeParts
/** `ends`: it ends by itself when asked to stop. */
const fork = (ends = true) => (o: Fake['o']): Fake => {
  let onMessage: (m: unknown) => void = () => undefined, onOutput: (t: string, e: boolean) => void = () => undefined, onExit: (c: number | null) => void = () => undefined
  const c: Fake = {
    o, got: [], killed: false,
    post: (m) => { c.got.push(m as ToNative); if ((m as ToNative).t === 'stop' && ends) queueMicrotask(() => { onExit(0) }) },
    onMessage: (cb) => { onMessage = cb }, onOutput: (cb) => { onOutput = cb }, onExit: (cb) => { onExit = cb },
    kill: () => { c.killed = true; queueMicrotask(() => { onExit(null) }) },
    say: (m) => { onMessage(m) }, print: (t, e = false) => { onOutput(t, e) }, exit: (code) => { onExit(code) },
  }
  forked.push(c)
  return c
}
const plugin = async (id: string, json: object, files: string[] = ['native.cjs'], under = '') => {
  const at = join(dir, 'plugins', under, id)
  await mkdir(at, { recursive: true })
  await writeFile(join(at, 'plugin.json'), JSON.stringify(json))
  for (const f of files) await writeFile(join(at, f), '')
}
const GOOD = { name: 'Radio', native: 'native.cjs', permissions: ['native'] }
/** Starts it, with its process saying that it is loaded. */
const start = async (id: string) => {
  const n = forked.length, done = parts.start(id)
  for (let i = 0; i < 50 && forked.length === n; i++) await new Promise((r) => setTimeout(r, 2))
  forked.at(-1)!.say({ t: 'ready' })
  await done
  return forked.at(-1)!
}
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tgcs-native-'))
  forked = []; events = []
  parts = new NativeParts(join(dir, 'plugins'), join(dir, 'plugins-data'), fork())
  parts.on((e) => events.push(e))
})
afterEach(async () => {
  await parts.stopAll()
  await rm(dir, { recursive: true, force: true })
})

describe('the native part of a plugin', () => {
  it('is the file plugin.json names, in the plugin’s folder or where its zip was unpacked, with the permission', async () => {
    await plugin('radio', GOOD)
    await plugin('zipped', GOOD, ['native.cjs'], '.zip')
    await plugin('no-permission', { name: 'N', native: 'native.cjs', permissions: [] })
    await plugin('none', { name: 'N', permissions: ['native'] })
    await plugin('outside', { name: 'N', native: '../radio/native.cjs', permissions: ['native'] })
    await plugin('missing', GOOD, [])
    expect(await nativeFile(join(dir, 'plugins'), 'radio')).toBe(join(dir, 'plugins', 'radio', 'native.cjs'))
    expect(await nativeFile(join(dir, 'plugins'), 'zipped')).toBe(join(dir, 'plugins', '.zip', 'zipped', 'native.cjs'))
    await expect(nativeFile(join(dir, 'plugins'), 'no-permission')).rejects.toThrow(/permission native/)
    await expect(nativeFile(join(dir, 'plugins'), 'none')).rejects.toThrow(/names no native part/)
    await expect(nativeFile(join(dir, 'plugins'), 'outside')).rejects.toThrow(/names no native part/)
    await expect(nativeFile(join(dir, 'plugins'), 'missing')).rejects.toThrow(/no file native.cjs/)
    for (const id of ['', '..', '../radio', '.zip', 'a/b']) await expect(nativeFile(join(dir, 'plugins'), id)).rejects.toThrow(/no plugin|not in the plugins folder/)
  })
  it('starts in a process told its file and a folder of its own, and talks both ways', async () => {
    await plugin('radio', GOOD)
    const c = await start('radio')
    expect(c.o).toEqual({ id: 'radio', file: join(dir, 'plugins', 'radio', 'native.cjs'), data: join(dir, 'plugins-data', 'radio') })
    parts.send('radio', { mode: 3 })
    c.say({ t: 'message', data: new Uint8Array([7]) })
    c.print('link up\nvideo 30 fps\n')
    expect(c.got).toEqual([{ t: 'message', data: { mode: 3 } }])
    expect(events).toEqual([{ id: 'radio', type: 'message', data: new Uint8Array([7]) }, { id: 'radio', type: 'log', text: 'link up', error: false }, { id: 'radio', type: 'log', text: 'video 30 fps', error: false }])
    expect(() => { parts.send('other', 1) }).toThrow(/not running/)
  })
  it('one whose file does not load fails with its error and is ended', async () => {
    await plugin('radio', GOOD)
    const done = parts.start('radio')
    for (let i = 0; i < 50 && !forked.length; i++) await new Promise((r) => setTimeout(r, 2))
    forked[0]!.say({ t: 'failed', error: 'SyntaxError: Unexpected token' })
    await expect(done).rejects.toThrow('SyntaxError: Unexpected token')
    expect(forked[0]!.killed).toBe(true)
    expect(parts.running).toEqual([])
  })
  it('one that ends by itself is told of with what it last wrote; one that was asked to end is not', async () => {
    await plugin('radio', GOOD)
    const c = await start('radio')
    c.print('Error: port busy\n', true)
    c.exit(1)
    expect(events.at(-1)).toEqual({ id: 'radio', type: 'exit', code: 1, error: 'Error: port busy' })
    expect(parts.running).toEqual([])
    const again = await start('radio')
    events = []
    await parts.stop('radio')
    expect(again.got).toEqual([{ t: 'stop' }])
    expect(again.killed).toBe(false)
    expect(events).toEqual([])
  })
  it('started again (the window was loaded again), the one that ran is ended first', async () => {
    await plugin('radio', GOOD)
    const first = await start('radio'), second = await start('radio')
    expect(first.got).toEqual([{ t: 'stop' }])
    expect(second).not.toBe(first)
    expect(parts.running).toEqual(['radio'])
  })
})
