/** What is said of a write that is canceled after the vehicle has the plan. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { newItem } from '@tgcs/core/mission/items.ts'
import { useToasts } from '../src/components/toasts.ts'
import { editor } from '../src/plan/context.ts'
import { writePlan } from '../src/plan/transfer.tsx'
import { link } from '../src/stores/clients.ts'
import { useVehicles } from '../src/stores/vehicles.ts'

let cancel = () => {}
vi.mock('../src/components/dialogs.tsx', async (real) => ({ ...(await real<object>()), ask: (render: (done: () => void) => { props: { onCancel(): void } }) => {
  cancel = render(() => {}).props.onCancel
  return Promise.resolve()
} }))
vi.mock('../src/stores/vehicles.ts', async (real) => ({ ...(await real<object>()), readParam: (name: string) => (name === 'WP_RADIUS' ? { name, value: 1 } : undefined) }))

let sent: string[] = [], answer: (method: string) => unknown = () => undefined
beforeEach(() => {
  sent = []
  useToasts.setState({ toasts: [] })
  vi.spyOn(link, 'call').mockImplementation((async (m: string) => {
    sent.push(m)
    return m === 'params.write' ? [{ ok: true }] : answer(m)
  }) as never)
  useVehicles.setState({ selected: 'L/1/1', vehicles: { 'L/1/1': { key: 'L/1/1', linkId: 'L', sysid: 1, firmware: 'ArduPlane' } as VehicleInfo } })
  editor.type = 0
  editor.setVehicleItems(0, [newItem(MAV_CMD.WAYPOINT, { frame: 3, lat: 34.1, lng: -118.5, alt: 100 })], true)
  editor.setHome({ lat: 34.2, lng: -118.5, alt: 200 })
})
afterEach(() => { vi.restoreAllMocks() })
const said = () => useToasts.getState().toasts.map((t) => [t.tone, t.title, t.text])

it.each([['the home is read', 'vehicle.getHome'], ['the write ends', 'plan.write']])('it was written, and the radii go too, where Cancel comes as %s', async (_, during) => {
  answer = (m) => {
    if (m === during) cancel()
    return m === 'plan.write' ? 'written' : undefined
  }
  await writePlan('Standard')
  expect(said()).toEqual([['success', 'The mission was written', undefined]])
  expect(sent.at(-1)).toBe('params.write')
})
it('and that it was not checked, where Cancel came before that', async () => {
  answer = (m) => (m === 'plan.write' ? 'unchecked' : undefined)
  await writePlan('MAVFTP')
  expect(said()).toEqual([['caution', 'The mission was written', 'Not checked: canceled']])
})
it('says nothing of one that was canceled before', async () => {
  answer = () => {
    cancel()
    throw new Error('Canceled')
  }
  await writePlan('Standard')
  expect([said(), sent]).toEqual([[], ['plan.write']])
})
