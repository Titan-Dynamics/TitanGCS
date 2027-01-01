import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { relayHosts } from '../../web/src/relay-hosts.ts'
import { fromBase64, startNative, toBase64 } from '../src/native.ts'

const java = join(import.meta.dirname, '../android/app/src/main')
describe('the Android app', () => {
  it('relays the same servers as the browser app’s', () => {
    const text = readFileSync(join(java, 'java/com/titandynamics/titangcs/Relay.java'), 'utf8')
    const hosts = [.../HOSTS = \{([^}]*)\}/.exec(text)![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1])
    expect(hosts).toEqual(Object.entries(relayHosts).map(([host, by]) => `${by}://${host}`))
  })
  it('passes every byte', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i)
    expect(fromBase64(toBase64(all))).toEqual(all)
  })
  it('saves a file in parts, for the name it was given there, and none where the person wants none', async () => {
    const sent: Uint8Array[] = [], closed: string[] = []
    let wanted = true
    const host = await startNative({
      addListener: async () => ({ remove: async () => undefined }),
      saveFile: async () => (wanted ? { id: 'file:1', name: 'mine.txt' } : {}),
      write: async ({ data }: { data: string }) => void sent.push(fromBase64(data)),
      close: async ({ id }: { id: string }) => void closed.push(id),
    } as unknown as Parameters<typeof startNative>[0])
    const all = Uint8Array.from({ length: 1_300_000 }, (_, i) => i * 7)
    expect(await host.save('flight.txt', (as) => new Blob([as === 'mine.txt' ? all : as]))).toBe('mine.txt')
    expect(sent.length).toBeGreaterThan(1)
    expect(Buffer.concat(sent).equals(Buffer.from(all))).toBe(true)
    expect(closed).toEqual(['file:1'])
    wanted = false
    sent.length = 0
    expect(await host.save('flight.txt', () => new Blob([all]))).toBeNull()
    expect(sent).toEqual([])
  })
  it('keeps what comes before the page knows the line, and says once that it is gone', async () => {
    const on: Record<string, (e: never) => void> = {}
    const say = (event: string, e: object) => on[event]!(e as never)
    const plugin = {
      list: async () => ({ ports: [], addresses: [] }),
      async openUsb() {
        say('data', { id: 'a', data: toBase64(Uint8Array.of(1, 2)) })
        return { id: 'a' }
      },
      openNet: async () => ({ id: 'n' }), write: async () => undefined, close: async () => undefined, keepRunning: async () => undefined, keepScreenOn: async () => undefined,
      addListener: async (event: string, f: (e: never) => void) => {
        on[event] = f
        return { remove: async () => undefined }
      },
    }
    const host = await startNative(plugin as unknown as Parameters<typeof startNative>[0])
    const got: number[] = [], gone: string[] = []
    await host.open({ kind: 'usb', device: 'd', port: 0, baud: 460800 }, (d) => got.push(...d), (why) => gone.push(why))
    say('data', { id: 'a', data: toBase64(Uint8Array.of(3)) })
    expect(got).toEqual([1, 2, 3])
    say('gone', { id: 'a', why: 'unplugged' })
    say('gone', { id: 'a', why: 'unplugged' })
    say('data', { id: 'a', data: toBase64(Uint8Array.of(4)) })
    expect(gone).toEqual(['unplugged'])
    expect(got).toEqual([1, 2, 3])
  })
})
