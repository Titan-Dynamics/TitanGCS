/** PLAN's write by MAVFTP, with Cancel at its several moments. */
import { expect, it } from 'vitest'
import type { HostContext } from '../../src/host/feature.ts'
import { planFeature } from '../../src/host/plan.ts'
import { packMission } from '../../src/link/mission-ftp.ts'
import { MAV_CMD } from '../../src/mavlink/index.ts'
import { newItem } from '../../src/mission/items.ts'
import { openLink } from '../link/fake.ts'

const items = [newItem(MAV_CMD.WAYPOINT, { frame: 0, lat: 34, lng: -118, alt: 200 }), newItem(MAV_CMD.WAYPOINT, { frame: 3, lat: 34.1, lng: -118, alt: 100 })]
function write(cancelIn: 'upload' | 'check' | undefined) {
  const { link, vehicle } = openLink()
  const v = vehicle(), stop = new AbortController(), events: string[] = []
  const cancel = (at: string) => {
    if (at !== cancelIn) return
    stop.abort()
    throw new Error('Canceled')
  }
  const ftp = { uploadFile: async () => { cancel('upload') }, getFile: async () => {
    cancel('check')
    return packMission(items, 0)
  } }
  const f = planFeature({ at: () => [link, v], ftp: () => ftp, emit: (e: string) => { events.push(e) } } as unknown as HostContext)
  const done = Promise.resolve(f.handlers['plan.write']({ vehicle: 'L/1/1', type: 0, items, method: 'MAVFTP' }, { signal: stop.signal, progress() {} }))
  return { done, events, v }
}
it('is written once it was read back', async () => {
  const w = write(undefined)
  expect([await w.done, w.events, w.v.items(0).size]).toEqual(['written', ['mission'], 2])
})
it('is written and not checked where Cancel comes as it is read back: the vehicle has the file', async () => {
  const w = write('check')
  expect([await w.done, w.events, w.v.items(0).size]).toEqual(['unchecked', ['mission'], 2])
})
it('is not written where Cancel comes before', async () => {
  const w = write('upload')
  await expect(w.done).rejects.toThrow('Canceled')
  expect([w.events, w.v.items(0).size]).toEqual([[], 0])
})
