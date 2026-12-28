/** The transfers of one vehicle take turns: each of them closes the file that is open as it starts. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ftpOf, loadParams } from '../../src/link/index.ts'
import { GCS_COMPONENT, MAV_PROTOCOL_CAPABILITY } from '../../src/mavlink/index.ts'
import { FakeFtpServer, random } from '../ftp/fake-server.ts'
import { openLink } from './fake.ts'

beforeEach(() => void vi.useFakeTimers({ now: 1_700_000_000_000 }))
afterEach(() => void vi.useRealTimers())

const LOG = '/APM/LOGS/00000001.BIN'
/** A param.pck with one parameter, a float. */
function packed(name: string, value: number): Uint8Array {
  const head = [0x1b, 0x67, 1, 0, 1, 0, 4, (name.length - 1) << 4, ...[...name].map((c) => c.charCodeAt(0))]
  const out = new Uint8Array(head.length + 4)
  out.set(head)
  new DataView(out.buffer).setFloat32(head.length, value, true)
  return out
}
function vehicle(bytes: number) {
  const { t, link, say, heartbeat, vehicle: of } = openLink()
  heartbeat()
  const v = of(), server = new FakeFtpServer(), next = random(7)
  v.state.capabilities = MAV_PROTOCOL_CAPABILITY.FTP
  const log = Uint8Array.from({ length: bytes }, () => Math.floor(next() * 256))
  server.files.set(LOG, log)
  server.files.set('@PARAM/param.pck?withdefaults=1', packed('RTL_ALT', 3000))
  t.onSend = (f) => {
    if (f.is('FILE_TRANSFER_PROTOCOL')) server.send(Uint8Array.from({ length: 251 }, (_, i) => f.data.payload[i] ?? 0))
    if (f.is('PARAM_REQUEST_LIST')) setTimeout(() => say('PARAM_VALUE', { param_id: 'RTL_ALT', param_value: 3000, param_type: 9, param_count: 1, param_index: 0 }), 5)
  }
  server.onPayload((payload) => say('FILE_TRANSFER_PROTOCOL', { target_network: 0, target_system: link.config.gcsSysid, target_component: GCS_COMPONENT, payload: payload as unknown as number[] }))
  return { link, v, server, log, sent: () => t.names() }
}

it('the parameters are read after a log that is on its way, which comes whole', async () => {
  const { link, v, log, sent } = vehicle(60_000)
  const file = ftpOf(link, v).getFile(LOG, { burst: true })
  await vi.advanceTimersByTimeAsync(12)
  const by: string[] = [], list = loadParams(link, v, undefined, undefined, (how) => by.push(how))
  await vi.advanceTimersByTimeAsync(4000)
  expect(await file).toEqual(log)
  expect((await list).map((p) => [p.name, p.value])).toEqual([['RTL_ALT', 3000]])
  expect([by, sent().includes('PARAM_REQUEST_LIST')]).toEqual([['mavftp'], false])
})
it('they come by message where that would take long, and the log goes on', async () => {
  const { link, v, server, log } = vehicle(60_000)
  // a slow radio: it stands still for a while
  let still = true
  server.intercept = (r) => still && r.op !== 2
  const file = ftpOf(link, v).getFile(LOG, { burst: true })
  const by: string[] = [], list = loadParams(link, v, undefined, undefined, (how) => by.push(how))
  await vi.advanceTimersByTimeAsync(6000)
  expect([(await list).length, by]).toEqual([1, ['messages']])
  still = false
  await vi.advanceTimersByTimeAsync(20_000)
  expect(await file).toEqual(log)
})
