import { expect, it } from 'vitest'
import { linkMethods } from '../../src/api/link.ts'
import { portPair } from '../../src/rpc/pair.ts'
import { commands, forLaptop } from '../../src/share/access.ts'

/** Whether what a window of the laptop asks gets to the link host. */
function passes(m: string, p: unknown = {}, controller: string | null = 'pixel'): boolean {
  const [mine, host] = portPair()
  let reached = false
  forLaptop(host, () => controller ?? undefined).onMessage(() => { reached = true })
  mine.postMessage({ t: 'req', id: 1, m, p })
  return reached
}
/**
 * All that commands an aircraft or writes to one. A new method is refused to the laptop while a device has control, and fails here, until it is
 * put in this list or in LAPTOP (share/access.ts).
 */
const COMMANDS = {
  accel: 'calibrate confirm', camera: 'act imagePoint lookAt rates roiAt setting track wake zoom', compass: 'calibrate live liveDone', compassmot: 'run', cubeid: 'update', dataflash: 'erase', dowding: 'pointAt track',
  dronecan: 'connect filter gps prepareSlcan restart saveParams setParam update writeFile', esp8266: 'reset write', ftp: 'createDirectory remove rename upload write', joystick: 'run', mission: 'clear read write', motor: 'test', osd: 'setSlots',
  output: 'start', outputs: 'drive', params: 'read readNames refresh write writeByName', passthrough: 'run', plan: 'read write', px4flow: 'focus', repl: 'open write', scripts: 'run', signing: 'use vehicle', sik: 'failsafe program reset save',
  swarm: 'change goTo run', terminal: 'write', transponder: 'connect control save',
  vehicle: 'arm command commandInt getHome guided reboot sendMessage sendText setAlt setAltOffset setMode setOrigin setWPCurrent triggerCamera',
}
it('while a device has control, no window of the laptop commands the aircraft or writes to it', () => {
  const listed = Object.entries(COMMANDS).flatMap(([area, names]) => names.split(' ').map((n) => `${area}.${n}`))
  expect(Object.keys(linkMethods).filter((m) => commands(m, {})).sort()).toEqual(listed.sort())
  for (const m of listed) expect([m, passes(m), passes(m, {}, null)]).toEqual([m, false, true])
})
it('what stops something, reads, or tells of an emergency goes on', () => {
  for (const m of ['motor.stop', 'outputs.stop', 'scripts.abort', 'mirror.remove', 'vehicle.state', 'ftp.list', 'rtk.start', 'remoteid.emergency', 'share.takeBack']) expect([m, passes(m)]).toEqual([m, true])
})
it('a Mirror may be added that listens, and none that controls', () => {
  const to = { kind: 'tcplisten', port: 5790 }
  expect([passes('mirror.add', { to, write: false }), passes('mirror.add', { to, write: true })]).toEqual([true, false])
})
