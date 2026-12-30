/** Which waypoints are shown as visited: those the vehicle was at, and not all with a lower number than the current one. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setWPCurrent } from '../../src/link/commands.ts'
import { clearMission } from '../../src/link/index.ts'
import { openLink } from './fake.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function flying() {
  const p = openLink()
  p.heartbeat()
  const at = (seq: number) => p.say('MISSION_CURRENT', { seq })
  const reached = (seq: number) => p.say('MISSION_ITEM_REACHED', { seq })
  return { ...p, at, reached, visited: () => p.vehicle().info.visited }
}

it('they stay after the last one, and as the mission goes round again', () => {
  const { at, reached, visited } = flying()
  at(1)
  expect(visited()).toBeUndefined()
  for (const n of [1, 2, 3]) { reached(n); at(n + 1) }
  expect(visited()).toEqual([1, 2, 3])
  reached(4)
  at(4)
  expect(visited()).toEqual([1, 2, 3, 4])
  at(1)
  expect(visited()).toEqual([1, 2, 3, 4])
})

it('one whose message was lost counts as the vehicle goes on to the next, and those a jump leaves out do not', () => {
  const { at, reached, visited } = flying()
  at(1)
  at(2)
  expect(visited()).toEqual([1])
  reached(2)
  at(6)
  expect(visited()).toEqual([1, 2])
})

it('choosing one starts over: only those flown to from then on', async () => {
  const { t, link, at, reached, visited, vehicle } = flying()
  at(1)
  reached(1)
  at(2)
  t.onSend = (f) => { if (f.is('MISSION_SET_CURRENT')) at(f.data.seq) }
  await expect(setWPCurrent(link, vehicle(), 3)).resolves.toMatchObject({ outcome: 'accepted' })
  expect(visited()).toBeUndefined()
  reached(3)
  at(4)
  expect(visited()).toEqual([3])
  // the one it is on its way to already
  await setWPCurrent(link, vehicle(), 4)
  expect(visited()).toBeUndefined()
})

it('one that the vehicle did not take leaves them', async () => {
  const { link, at, reached, visited, vehicle } = flying()
  at(1)
  reached(1)
  at(2)
  const r = setWPCurrent(link, vehicle(), 3)
  await vi.advanceTimersByTimeAsync(20_000)
  await r
  at(3)
  expect(visited()).toEqual([1, 2])
})

it('another mission or another flight has none', async () => {
  const { t, link, say, reached, visited, vehicle } = flying()
  t.onSend = (f) => { if (f.is('MISSION_CLEAR_ALL')) say('MISSION_ACK', { type: 0, target_system: 255, target_component: 190 }) }
  reached(1)
  await clearMission(link, vehicle(), 0)
  expect(visited()).toBeUndefined()
  reached(1)
  const arm = (armed: boolean) => say('HEARTBEAT', { type: 2, autopilot: 3, base_mode: armed ? 209 : 81, custom_mode: 0, system_status: 3, mavlink_version: 3 })
  arm(false)
  expect(visited()).toEqual([1])
  arm(true)
  expect(visited()).toBeUndefined()
  reached(1)
  arm(false)
  expect(visited()).toEqual([1])
})
