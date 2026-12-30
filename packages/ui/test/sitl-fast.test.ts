/** Fast initialize: the simulator starts fast, and goes at the speed that was asked for once it may be armed. sitl/run.ts */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { StartOptions } from '../src/sitl/run.ts'

const world = vi.hoisted(() => ({ run: 0, started: [] as number[], written: [] as unknown[], ready: false, takes: true, tell: (_: unknown): void => undefined }))
const status = (running: boolean) => ({ run: world.run, running, printed: [], instances: running ? [{ instance: 0, port: 5760, sysid: 1, running: true, camera: {} }] : [] })
vi.mock('../src/stores/clients.ts', async (real) => ({
  ...(await real<object>()),
  link: {
    on: () => undefined,
    call: (method: string, p: { values: { name: string; value: number }[] }) => {
      if (method === 'params.write') world.written.push(p.values[0])
      return Promise.resolve([{ ok: world.takes }])
    },
  },
  services: {
    on: (_: string, f: (s: unknown) => void) => { world.tell = f },
    onAttach: () => undefined,
    call: (method: string, p: { speedup: number }) => {
      if (method !== 'sitl.start') return Promise.resolve(0)
      world.started.push(p.speedup)
      world.run++
      world.tell(status(true))
      return Promise.resolve({ host: '127.0.0.1', port: 5760 })
    },
  },
}))
vi.mock('../src/stores/connect.ts', async (real) => ({ ...(await real<object>()), connect: () => Promise.resolve(false), disconnect: () => Promise.resolve() }))
vi.mock('../src/stores/vehicles.ts', async (real) => ({ ...(await real<object>()), readField: () => world.ready, readParam: () => ({ value: 10 }) }))
const { setSpeed, startVehicle } = await import('../src/sitl/run.ts')
const { useLinks } = await import('../src/stores/vehicles.ts')

const start = (o: Partial<StartOptions>) => startVehicle('Plane', {
  vehicle: 'plane', model: '', home: { lat: 0, lng: 0, heading: 0 }, speedup: 1, fast: true, wipe: false, extra: '', release: 'OFFICIAL', wind: { speed: 0, direction: 0, turbulence: 0 },
  logging: false, camera: {} as StartOptions['camera'], radio: undefined, ...o,
}, false)
const connected = (yes: boolean) => useLinks.setState({ links: yes ? { l: { id: 'l', kind: 'tcp', label: 'TCP 127.0.0.1:5760', vehicles: ['l:1:1'] } } : {} } as never)
const slowed = (value: number) => ({ name: 'SIM_SPEEDUP', value })

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(world, { started: [], written: [], ready: false, takes: true })
  connected(false)
})
afterEach(async () => {
  world.tell(status(false))
  await vi.advanceTimersByTimeAsync(1000)
  vi.useRealTimers()
})

test('it slows down once it may be armed, until the vehicle took it', async () => {
  await start({ speedup: 2 })
  expect(world.started).toEqual([10])
  connected(true)
  await vi.advanceTimersByTimeAsync(3000)
  expect(world.written).toEqual([])
  Object.assign(world, { ready: true, takes: false })
  await vi.advanceTimersByTimeAsync(250)
  expect(world.written).toEqual([slowed(2)])
  world.takes = true
  await vi.advanceTimersByTimeAsync(5000)
  expect(world.written).toEqual([slowed(2), slowed(2)])
})

test('one that may not be armed is slowed down too, counted from when it is connected', async () => {
  await start({})
  await vi.advanceTimersByTimeAsync(60_000)
  connected(true)
  await vi.advanceTimersByTimeAsync(14_000)
  expect(world.written).toEqual([])
  await vi.advanceTimersByTimeAsync(2000)
  expect(world.written).toEqual([slowed(1)])
})

test('a speed that a person chose meanwhile stays', async () => {
  await start({})
  connected(true)
  await vi.advanceTimersByTimeAsync(1000)
  await setSpeed(4)
  world.ready = true
  await vi.advanceTimersByTimeAsync(20_000)
  expect(world.written).toEqual([slowed(4)])
  // the next start is another
  await start({})
  await vi.advanceTimersByTimeAsync(1000)
  expect(world.written).toEqual([slowed(4), slowed(1)])
})

test('without it, or at such a speed anyway, it starts as asked', async () => {
  connected(true)
  world.ready = true
  await start({ fast: false })
  await start({ speedup: 20 })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(world.started).toEqual([1, 20])
  expect(world.written).toEqual([])
})
