/** Mission, fence and rally transfer. TP mav_mission.cs over MAVLinkInterface.cs getWPCount, getWP, setWPTotal and setWP. */
import { GCS_COMPONENT } from '../mavlink/frame.ts'
import { LOCATION_COMMANDS, MAV_MISSION_RESULT, MAV_PROTOCOL_CAPABILITY } from '../mavlink/generated/enums.ts'
import { enumName } from '../mavlink/names.ts'
import type { MavFrame } from '../mavlink/frame.ts'
import { missionNoun, type MissionItem, type MissionType } from '../mission/item.ts'
import { CancelledError, itemFromWire, LinkError, type Link, type OnProgress } from './link.ts'
import type { Vehicle } from './vehicle.ts'

/** MAV_MISSION_RESULT's name, or the number */
export const resultName = (r: number): string => enumName(MAV_MISSION_RESULT, r) ?? String(r)

export function check(link: Link, v: Vehicle, type: MissionType): void {
  if (!link.isOpen || link.playback) throw new LinkError('Please connect first')
  const fence = v.hasCapability(MAV_PROTOCOL_CAPABILITY.MISSION_FENCE)
  if (!fence && type === 1) throw new LinkError('Fence mission items not supported, please use legacy geofence')
  if (!fence && !v.mavlinkv2 && type !== 0) throw new LinkError('Mission type only supported under MAVLink 2')
}
const forUs = (link: Link, f: MavFrame) => f.isTargetedTo(link.config.gcsSysid, GCS_COMPONENT)
const to = (v: Vehicle) => ({ target_system: v.sysid, target_component: v.compid })

/** Everything of a vehicle's plan that takes more than one message, one after another. */
export const planTurn = <T>(link: Link, v: Vehicle, f: () => Promise<T>): Promise<T> => link.exclusive(`${v.key}:mission`, f)

/** the vehicles that a mission is being written to, or is about to be */
const writing = new WeakSet<Vehicle>()
const itemTurn = <T>(link: Link, v: Vehicle, f: () => Promise<T>): Promise<T> => link.exclusive(`${v.key}:item`, f)
/** Writes to a vehicle's plan. The mission's own answers are the same as those to a single item (`sendItem`), which waits outside. */
export const writeTurn = <T>(link: Link, v: Vehicle, type: MissionType, f: () => Promise<T>): Promise<T> => planTurn(link, v, async () => {
  if (type !== 0) return f()
  writing.add(v)
  try {
    const r = await itemTurn(link, v, f)
    v.visited.clear()
    return r
  } finally {
    writing.delete(v)
  }
})
/** Not later either: a fly-to that waits for a long mission to be written would go out when nobody expects it. */
export function notWhileWriting(v: Vehicle): void {
  if (writing.has(v)) throw new LinkError('A mission is being written')
}
/** The item that has a plane fly to a point (2), or a vehicle change its altitude (3), at once. */
export async function sendItem(link: Link, v: Vehicle, item: MissionItem, current: 2 | 3, signal?: AbortSignal): Promise<number> {
  notWhileWriting(v)
  return itemTurn(link, v, () => setItem(link, v, item, 0, 0, { current, signal }))
}

export function readMission(link: Link, v: Vehicle, type: MissionType, signal?: AbortSignal, onProgress?: OnProgress): Promise<MissionItem[]> {
  return planTurn(link, v, async () => {
    check(link, v, type)
    onProgress?.({ percent: 0, text: 'Getting WP count' })
    const count = await link.request<number>({
      what: `number of ${missionNoun(type)} items`, timeout: 700, retries: 6, signal,
      send: () => link.send('MISSION_REQUEST_LIST', { ...to(v), mission_type: type }, v),
      expect: (done) => [link.subscribe('MISSION_COUNT', v, (d, f) => {
        if (forUs(link, f) && d.mission_type === type) done(d.count)
      })],
    })
    const items: MissionItem[] = []
    for (let seq = 0; seq < count; seq++) {
      onProgress?.({ percent: Math.floor((seq * 100) / count), text: `Getting WP ${seq}` })
      items.push(await readItem(link, v, type, seq, signal))
    }
    link.send('MISSION_ACK', { ...to(v), type: 0, mission_type: type }, v)
    onProgress?.({ percent: 100, text: 'Done' })
    return items
  })
}

/** TP getWPAsync. An item for another index is asked for again at once. */
export function readItem(link: Link, v: Vehicle, type: MissionType, seq: number, signal?: AbortSignal): Promise<MissionItem> {
  const int = v.missionInt
  return link.request<MissionItem>({
    what: `${missionNoun(type)} item ${seq}`, timeout: 2500, retries: 5, signal,
    send: () => link.send(int ? 'MISSION_REQUEST_INT' : 'MISSION_REQUEST', { ...to(v), seq, mission_type: type }, v),
    expect: (done, again) => (['MISSION_ITEM', 'MISSION_ITEM_INT'] as const).map((name) =>
      link.subscribe(name, v, (d, f) => {
        if (!forUs(link, f) || d.mission_type !== type) return
        if (d.seq !== seq) again(true)
        else done(itemFromWire(d, name === 'MISSION_ITEM_INT'))
      })),
  })
}

/** TP mav_mission.upload */
export function writeMission(link: Link, v: Vehicle, type: MissionType, items: readonly MissionItem[], signal?: AbortSignal, onProgress?: OnProgress): Promise<void> {
  return writeTurn(link, v, type, async () => {
    check(link, v, type)
    if (link.readOnly) throw new LinkError('This link is read only')
    const refused = await setCount(link, v, type, items.length, signal)
    // TP goes on to send the items whatever the answer to the count; the vehicle has said no, so stop here
    if (refused !== undefined && refused !== MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED)
      throw new LinkError(`The vehicle refused the ${missionNoun(type)}: ${resultName(refused)}`)
    for (let a = 0; a < items.length; a++) {
      if (signal?.aborted) throw new CancelledError()
      const item = items[a]!
      const n = a
      onProgress?.({ percent: Math.floor((a * 100) / items.length), text: `Uploading WP ${a}` })
      const partial = () => link.send('MISSION_WRITE_PARTIAL_LIST', { ...to(v), start_index: n, end_index: items.length, mission_type: type }, v)
      const opt = { int: v.missionInt, total: items.length, signal }
      let ans = await setItem(link, v, item, n, type, opt)
      if (ans === MAV_MISSION_RESULT.MAV_MISSION_ERROR) {
        partial()
        ans = await setItem(link, v, item, n, type, opt)
      }
      if (ans === MAV_MISSION_RESULT.MAV_MISSION_NO_SPACE) throw new LinkError("Upload failed, please reduce the number of wp's")
      if (ans === MAV_MISSION_RESULT.MAV_MISSION_INVALID)
        throw new LinkError(`Upload failed, mission was rejected by the vehicle: item had a bad option, wp ${a} ${resultName(ans)}`)
      if (ans === MAV_MISSION_RESULT.MAV_MISSION_INVALID_SEQUENCE) {
        try {
          a = (await requestedSeq(link, v, signal)) - 1
        } catch (e) {
          if (e instanceof CancelledError) throw e
          partial()
        }
        continue
      }
      if (ans !== MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED) throw new LinkError(`Upload of ${missionNoun(type)} failed at item ${a}: ${resultName(ans)}`)
    }
    const kept = v.items(type)
    kept.clear()
    items.forEach((x, i) => kept.set(i, x))
    onProgress?.({ percent: 100, text: 'Done' })
  })
}

/** TP setWPTotalAsync. Resolves with the result if the vehicle answered the count with an acknowledgement. */
export function setCount(link: Link, v: Vehicle, type: MissionType, count: number, signal?: AbortSignal): Promise<number | undefined> {
  return link.request<number | undefined>({
    what: `${missionNoun(type)} count`, timeout: 700, retries: 3, signal,
    send: () => link.send('MISSION_COUNT', { ...to(v), count, mission_type: type }, v),
    expect: (done) => [
      ...(['MISSION_REQUEST', 'MISSION_REQUEST_INT'] as const).map((name) =>
        link.subscribe(name, v, (d, f) => {
          if (forUs(link, f) && d.mission_type === type && (d.seq === 0 || d.seq === 1)) done(undefined)
        })),
      link.subscribe('MISSION_ACK', v, (d, f) => {
        if (forUs(link, f) && d.mission_type === type) done(d.type)
      }),
    ],
  })
}

/** TP setWPAsync. Also the guided (current 2) and altitude (current 3) forms, which `sendItem` sends. */
export function setItem(link: Link, v: Vehicle, item: MissionItem, seq: number, type: MissionType, o: { int?: boolean; current?: number; total?: number; signal?: AbortSignal | undefined } = {}): Promise<number> {
  const k = LOCATION_COMMANDS.has(item.command) ? 1e7 : 1
  const body = {
    ...to(v), seq, frame: item.frame, command: item.command, current: o.current ?? 0, autocontinue: 1,
    param1: item.p1, param2: item.p2, param3: item.p3, param4: item.p4, z: item.alt, mission_type: type,
  }
  return link.request<number>({
    what: `${missionNoun(type)} item ${seq}`, timeout: 450, retries: 10, signal: o.signal,
    send: () => {
      if (o.int) link.send('MISSION_ITEM_INT', { ...body, x: Math.trunc(item.lat * k), y: Math.trunc(item.lng * k) }, v)
      else link.send('MISSION_ITEM', { ...body, x: item.lat, y: item.lng }, v)
    },
    expect: (done, again) => [
      link.subscribe('MISSION_ACK', v, (d, f) => {
        if (!forUs(link, f) || d.mission_type !== type) return
        if (o.current === 2 && d.type === 0) v.guided = item
        done(d.type)
      }),
      // a guided or altitude item is answered by an acknowledgement alone: a request is of an upload
      ...(o.current ? [] : ['MISSION_REQUEST', 'MISSION_REQUEST_INT'] as const).map((name) =>
        link.subscribe(name, v, (d, f) => {
          if (!forUs(link, f) || d.mission_type !== type) return
          if (d.seq === seq + 1) done(MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED)
          else again(true)
        })),
    ],
  })
}

/** TP getRequestedWPNoAsync */
function requestedSeq(link: Link, v: Vehicle, signal?: AbortSignal): Promise<number> {
  return link.request<number>({
    what: 'requested item', timeout: 1500, retries: 0, signal, send: () => {},
    expect: (done) => (['MISSION_REQUEST', 'MISSION_REQUEST_INT'] as const).map((name) => link.subscribe(name, v, (d) => done(d.seq))),
  })
}

export async function clearMission(link: Link, v: Vehicle, type: MissionType): Promise<number> {
  check(link, v, type)
  if (link.readOnly) throw new LinkError('This link is read only')
  const r = await writeTurn(link, v, type, () => link.request<number>({
    what: `clear ${missionNoun(type)}`, timeout: 1000, retries: 3,
    send: () => link.send('MISSION_CLEAR_ALL', { ...to(v), mission_type: type }, v),
    expect: (done) => [link.subscribe('MISSION_ACK', v, (d, f) => {
      if (forUs(link, f) && d.mission_type === type) done(d.type)
    })],
  }))
  if (r === 0) v.items(type).clear()
  return r
}
