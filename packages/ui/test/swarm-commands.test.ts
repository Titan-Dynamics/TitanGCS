/** Commands to a swarm: what each kind is told for Takeoff and Land, and the Delay between them. fly/swarm/commands.ts */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_TYPE } from '@tgcs/core/mavlink/generated/enums.ts'

const sent = vi.hoisted(() => [] as string[])
const settings = vi.hoisted(() => ({ delay: 0, refused: new Set<string>() }))
vi.mock('../src/stores/index.ts', async (real) => ({
  ...(await real<object>()),
  link: {
    call: (method: string, p: { vehicle: string; mode?: string; arm?: boolean; command?: number }) => {
      const what = method === 'vehicle.setMode' ? p.mode! : method === 'vehicle.arm' ? (p.arm ? 'arm' : 'disarm') : `command ${p.command}`
      sent.push(`${p.vehicle} ${what}`)
      return Promise.resolve({ outcome: settings.refused.has(what) ? 'rejected' : 'accepted', text: '' })
    },
  },
  readSetting: () => settings.delay,
  readParam: (name: string, key: string) => (name === 'Q_ENABLE' ? { value: key === 'q' ? 1 : 0 } : undefined),
}))
const { cancelWaiting, each, kindOf, landOf, mixed, takeoffOf, useSaid, useWaiting } = await import('../src/fly/swarm/commands.ts')

const v = (key: string, firmware: string, type: number = MAV_TYPE.QUADROTOR) => ({ key, firmware, type, sysid: 1, compid: 1, canNode: false }) as unknown as VehicleInfo
const plane = v('p', 'ArduPlane', MAV_TYPE.FIXED_WING), quad = v('q', 'ArduPlane', MAV_TYPE.FIXED_WING), copter = v('c', 'ArduCopter2'), rover = v('r', 'ArduRover', MAV_TYPE.GROUND_ROVER)
beforeEach(() => {
  sent.length = 0
  settings.delay = 0
  settings.refused.clear()
})
afterEach(() => { vi.useRealTimers() })

test('each kind takes off and lands its own way', async () => {
  expect([plane, quad, copter, rover].map(kindOf)).toEqual(['plane', 'quadplane', 'copter', 'ground'])
  await each([plane, quad, copter], 'Takeoff', takeoffOf(5))
  expect(sent.filter((s) => s.startsWith('p '))).toEqual(['p TAKEOFF', 'p arm'])
  expect(sent.filter((s) => s.startsWith('q '))).toEqual(['q GUIDED', 'q arm', 'q command 22'])
  expect(sent.filter((s) => s.startsWith('c '))).toEqual(['c GUIDED', 'c arm', 'c command 22'])
  sent.length = 0
  await each([plane, quad, copter], 'Land', landOf)
  expect(sent).toEqual(['p AUTOLAND', 'q QLAND', 'c LAND'])
  // a rover is told nothing, and says why
  expect(await each([rover], 'Takeoff', takeoffOf(5))).toEqual([])
  expect(useSaid.getState().said['r']).toEqual({ text: 'Takeoff: Doesn’t fly', state: 'bad' })
})

test('a plane without AUTOLAND comes home in RTL, and says so', async () => {
  settings.refused.add('AUTOLAND')
  expect(await each([plane], 'Land', landOf)).toEqual(['p'])
  expect(sent).toEqual(['p AUTOLAND', 'p RTL'])
  expect(useSaid.getState().said['p']).toEqual({ text: 'Land: RTL, no AUTOLAND', state: 'ok' })
})

test('planes and copters are a mix; quadplanes fly as planes', () => {
  expect(mixed([plane, quad])).toBe(false)
  expect(mixed([plane, copter])).toBe(true)
})

test('with a Delay each waits its turn; a newer command, or Cancel, ends the wait; Disarm never waits', async () => {
  vi.useFakeTimers()
  settings.delay = 2
  const a = v('a', 'ArduCopter2'), b = v('b', 'ArduCopter2'), c = v('c', 'ArduCopter2')
  let started = false
  const first = each([a, b, c], 'RTL', (x) => [(y) => { void x; return Promise.resolve({ outcome: 'accepted', text: '' }).then((r) => { sent.push(`${y.key} RTL`); return r }) }], { started: () => { started = true } })
  await vi.advanceTimersByTimeAsync(0)
  expect([sent, started, useWaiting.getState().waiting.size]).toEqual([['a RTL'], true, 2])
  expect(useSaid.getState().said['c']?.text).toBe('RTL in 4 s')
  // a newer command to b: its RTL is not sent
  await each([b], 'Disarm', [(y) => { sent.push(`${y.key} disarm`); return Promise.resolve({ outcome: 'accepted', text: '' }) }], { now: true })
  expect(sent).toEqual(['a RTL', 'b disarm'])
  cancelWaiting()
  expect(await first).toEqual(['a'])
  await vi.advanceTimersByTimeAsync(5000)
  expect([sent, useWaiting.getState().waiting.size, useSaid.getState().said['c']?.text]).toEqual([['a RTL', 'b disarm'], 0, 'Cancelled'])
})
