/** A window whose page crashes is loaded again, and one that keeps doing so asks. */
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const box = vi.hoisted(() => ({ asked: [] as string[], answer: (_: { response: number }) => undefined as void }))
vi.mock('electron', () => ({ dialog: { showMessageBox: (_w: unknown, o: { message: string }) => new Promise((done) => { box.asked.push(o.message); box.answer = done }) } }))
vi.mock('../src/main/errors.ts', () => ({ underTest: false }))
const { recover } = await import('../src/main/crashes.ts')

function open() {
  const page = Object.assign(new EventEmitter(), { forcefullyCrashRenderer: vi.fn() })
  const win = Object.assign(new EventEmitter(), { webContents: page, isDestroyed: () => false, destroy: vi.fn() })
  const did: string[] = [], log = vi.fn()
  recover(win as unknown as BrowserWindow, 'fft', { write: log }, { gone: () => did.push('gone'), load: () => did.push('load') })
  return { win, page, did, log, crash: (reason = 'crashed') => page.emit('render-process-gone', {}, { reason, exitCode: -1 }) }
}
const answer = async (response: number) => {
  box.answer({ response })
  await vi.advanceTimersByTimeAsync(0)
}
beforeEach(() => {
  box.asked = []
  vi.useFakeTimers()
})
afterEach(() => void vi.useRealTimers())

it('loads the page again, after what main had for the old one is let go, and writes it down', () => {
  const w = open()
  w.crash()
  expect([w.did, box.asked, w.log.mock.calls[0]?.[2]]).toEqual([['gone', 'load'], [], 'The page of fft ended: crashed, code -1'])
  w.crash('clean-exit')
  expect(w.did).toEqual(['gone', 'load'])
})
it('asks once it has crashed four times in a minute, and not when they are far apart', async () => {
  const w = open()
  for (let i = 0; i < 6; i++) {
    w.crash()
    vi.advanceTimersByTime(30_001)
  }
  expect([w.did.filter((d) => d === 'load').length, box.asked]).toEqual([6, []])
  const v = open()
  for (let i = 0; i < 4; i++) v.crash()
  expect([v.did.filter((d) => d === 'load').length, box.asked]).toEqual([3, ['This window keeps crashing.']])
  await answer(0)
  expect(v.did.filter((d) => d === 'load')).toHaveLength(4)
  for (let i = 0; i < 4; i++) v.crash()
  await answer(1)
  expect(v.win.destroy).toHaveBeenCalledTimes(1)
})
it('one that hangs is waited for or ended, and the question goes when it answers', async () => {
  const w = open()
  w.win.emit('unresponsive')
  await answer(0)
  expect(w.page.forcefullyCrashRenderer).not.toHaveBeenCalled()
  w.win.emit('unresponsive')
  w.win.emit('responsive')
  await answer(1)
  expect(w.page.forcefullyCrashRenderer).not.toHaveBeenCalled()
  w.win.emit('unresponsive')
  await answer(1)
  expect(w.page.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
})
