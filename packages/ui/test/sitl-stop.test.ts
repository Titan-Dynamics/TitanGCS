/** Stop leaves no connection to the simulator, whoever opened it, and takes no other. sitl/run.ts */
import { beforeEach, expect, test, vi } from 'vitest'
import type { SitlStatus } from '@tgcs/core/api/services.ts'

const world = vi.hoisted(() => ({ calls: [] as string[], tell: (_: unknown): void => undefined, attach: (): void => undefined, status: {} as unknown }))
vi.mock('../src/stores/clients.ts', async (real) => ({
  ...(await real<object>()),
  services: {
    on: (_: string, f: (s: unknown) => void) => { world.tell = f },
    onAttach: (f: () => void) => { world.attach = f },
    call: (method: string) => {
      world.calls.push(method)
      return Promise.resolve(method === 'sitl.status' ? world.status : undefined)
    },
  },
}))
vi.mock('../src/stores/connect.ts', async (real) => ({ ...(await real<object>()), disconnect: (id: string) => { world.calls.push(`disconnect ${id}`); return Promise.resolve() } }))
vi.mock('../src/sitl/hud-video.ts', () => ({ leaveHud: () => Promise.resolve(), playOnHud: () => Promise.resolve() }))
const { simulated, stopSitl } = await import('../src/sitl/run.ts')
const { useLinks } = await import('../src/stores/vehicles.ts')

const status = (...ports: { port: number; radio?: number }[]) => ({ run: 1, running: true, printed: [], instances: ports.map((p, i) => ({ instance: i, sysid: i + 1, running: true, camera: {}, ...p })) }) as unknown as SitlStatus
const links = (all: Record<string, [kind: string, label: string]>) => useLinks.setState({ links: Object.fromEntries(Object.entries(all).map(([id, [kind, label]]) => [id, { id, kind, label, vehicles: [] }])) as never })
beforeEach(() => { world.calls.length = 0 })

test('a window that was loaded again knows its links, and those a person opened', async () => {
  links({
    first: ['tcp', 'TCP 127.0.0.1:5760'], second: ['tcp', 'TCP 127.0.0.1:5762'], radio: ['udpcl', 'UDPCl 127.0.0.1:14601'],
    other: ['tcp', 'TCP 127.0.0.1:5770'], away: ['tcp', 'TCP 10.0.0.2:5760'], usb: ['serial', 'COM5'],
  })
  world.status = status({ port: 5760, radio: 14601 })
  world.attach()
  await vi.waitFor(() => expect(simulated().map((l) => l.id)).toEqual(['first', 'second', 'radio']))
  world.calls.length = 0
  await stopSitl()
  expect(world.calls).toEqual(['disconnect first', 'disconnect second', 'disconnect radio', 'sitl.stop'])
  // what is on those ports next is another's
  expect(simulated()).toEqual([])
})

test('every vehicle of a swarm is let go of', async () => {
  links({ a: ['tcp', 'TCP 127.0.0.1:5760'], b: ['tcp', 'TCP 127.0.0.1:5770'] })
  world.tell(status({ port: 5760 }, { port: 5770 }))
  await stopSitl()
  expect(world.calls).toEqual(['disconnect a', 'disconnect b', 'sitl.stop'])
})
