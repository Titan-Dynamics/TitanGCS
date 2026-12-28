/** What sends or reads a single item, while a mission is written. The vehicle answers both with the same messages. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { HostContext } from '../../src/host/feature.ts'
import { homeOnArm } from '../../src/host/home-on-arm.ts'
import { guidedTo, readMission, setAlt, writeMission } from '../../src/link/index.ts'
import { writeMissionFast } from '../../src/link/mission-fast.ts'
import { GCS_COMPONENT, MAV_CMD } from '../../src/mavlink/index.ts'
import { newItem } from '../../src/mission/items.ts'
import { openLink } from './fake.ts'

beforeEach(() => void vi.useFakeTimers({ now: 1_700_000_000_000 }))
afterEach(() => void vi.useRealTimers())

const items = [34, 34.1, 34.2].map((lat) => newItem(MAV_CMD.WAYPOINT, { frame: 3, lat, lng: -118, alt: 100 }))
/** As ArduPilot: while it is sent a mission it refuses to be read, and it takes a guided or altitude item at any time, with an acknowledgement. */
function plane() {
  const l = openLink(), GCS = { target_system: l.link.config.gcsSysid, target_component: GCS_COMPONENT }
  l.heartbeat(1)
  const v = l.vehicle(), got: number[] = [], single: number[] = []
  let total = 0, want = 0, receiving = false
  const soon = (f: () => void) => setTimeout(f, 5)
  const ack = (type: number) => soon(() => l.say('MISSION_ACK', { type, mission_type: 0, ...GCS }))
  const ask = () => soon(() => l.say('MISSION_REQUEST_INT', { seq: want, mission_type: 0, ...GCS }))
  l.t.onSend = (f) => {
    if (f.is('COMMAND_LONG')) soon(() => l.say('COMMAND_ACK', { command: f.data.command, result: 0 }))
    if (f.is('MISSION_COUNT')) {
      [total, want, receiving] = [f.data.count, 0, true]
      ask()
    }
    if (f.is('MISSION_REQUEST_LIST')) soon(() => l.say('MISSION_COUNT', { count: 3, mission_type: 0, ...GCS }))
    if (f.is('MISSION_REQUEST_INT')) {
      if (receiving) ack(14)
      else soon(() => l.say('MISSION_ITEM_INT', { seq: f.data.seq, command: 16, x: 340000000, y: -1180000000, mission_type: 0, ...GCS }))
    }
    if (!f.is('MISSION_ITEM') && !f.is('MISSION_ITEM_INT')) return
    if (f.data.current === 2 || f.data.current === 3) {
      single.push(f.data.current)
      return ack(0)
    }
    if (f.data.seq !== want) return
    got.push(want++)
    if (want < total) return ask()
    receiving = false
    ack(0)
  }
  return { ...l, v, got, single }
}
const run = (ms: number) => vi.advanceTimersByTimeAsync(ms)

it.each([['Write', writeMission], ['Write Fast', undefined]])('home is read after the mission when the vehicle is armed in the middle of it: %s', async (_, standard) => {
  const p = plane()
  const home = homeOnArm({ selected: () => [p.link, p.v] } as unknown as HostContext)
  // the timer of 100 ms finds it armed while the mission is on its way
  await run(95)
  p.v.state.armed = true
  const w = standard ? standard(p.link, p.v, 0, items) : writeMissionFast(p.link, p.v, items)
  await run(3000)
  await w
  expect(p.got).toEqual([0, 1, 2])
  expect(p.v.state.HomeLocation).toMatchObject({ lat: 34, lng: -118 })
  void home.stop?.()
})
it('a plane is not sent to a point, nor to another altitude or mode, in the middle of it, and is after it', async () => {
  const p = plane()
  const w = writeMission(p.link, p.v, 0, items)
  await run(1)
  const to = { lat: 35, lng: -118, alt: 50, frame: 3 }
  await expect(setAlt(p.link, p.v, 50)).rejects.toThrow('A mission is being written')
  await expect(guidedTo(p.link, p.v, to)).rejects.toThrow('A mission is being written')
  await run(1000)
  await w
  expect([p.got, p.single, p.t.names().filter((n) => n === 'SET_MODE' || n === 'COMMAND_LONG')]).toEqual([[0, 1, 2], [], []])
  const r = setAlt(p.link, p.v, 50)
  await run(100)
  expect([(await r).outcome, p.single]).toEqual(['accepted', [3]])
})
it('a mission waits for the item that was sent before it', async () => {
  const p = plane()
  const r = setAlt(p.link, p.v, 50), w = writeMission(p.link, p.v, 0, items)
  await run(1000)
  await w
  expect([(await r).outcome, p.got, p.single]).toEqual(['accepted', [0, 1, 2], [3]])
})
it('but one that is only read holds nothing up', async () => {
  const p = plane()
  const read = readMission(p.link, p.v, 0), r = setAlt(p.link, p.v, 50)
  await run(12)
  expect((await r).outcome).toBe('accepted')
  await run(1000)
  expect(await read).toHaveLength(3)
})
