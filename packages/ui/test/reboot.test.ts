/** Every button that reboots an autopilot asks in the same way, and none does it to a vehicle that is armed. docs/parity/safety.md */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import * as dialogs from '../src/components/dialogs.tsx'
import { useToasts } from '../src/components/toasts.ts'
import { actions } from '../src/fly/actions/actions.ts'
import { doAction } from '../src/fly/actions/run.ts'
import { askReboot } from '../src/params/actions.ts'
import { rebootAutopilot } from '../src/shell/commands.ts'
import { link } from '../src/stores/clients.ts'
import { useLinks, useVehicles } from '../src/stores/vehicles.ts'
import { dfuMode } from '../src/windows/firmware/tools.ts'
import { lockUpAutopilot, rebootVehicle } from '../src/windows/tools/run.ts'

const at = vi.hoisted(() => ({ armed: false }))
vi.mock('../src/stores/vehicles.ts', async (real) => ({ ...(await real<object>()), readField: (name: string) => (name === 'armed' ? at.armed : undefined) }))
vi.mock('../src/components/dialogs.tsx', async (real) => ({ ...(await real<object>()), confirm: vi.fn(() => Promise.resolve(true)), showMessage: vi.fn(() => Promise.resolve()), showError: vi.fn(() => Promise.resolve()) }))

const v = { key: 'L/1/1', linkId: 'L', sysid: 1, compid: 1, firmware: 'ArduCopter2' } as VehicleInfo
let sent: string[], answer: { outcome: string; text: string }
beforeEach(() => {
  [sent, answer, at.armed] = [[], { outcome: 'accepted', text: 'ACCEPTED' }, false]
  vi.spyOn(link, 'call').mockImplementation((async (m: string) => {
    sent.push(m)
    return answer
  }) as never)
  useVehicles.setState({ selected: v.key, vehicles: { [v.key]: v } })
  useLinks.setState({ links: { L: { id: 'L', state: 'open' } } } as never)
  useToasts.setState({ toasts: [] })
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const f of [dialogs.confirm, dialogs.showMessage, dialogs.showError]) vi.mocked(f).mockClear()
})
const action = (id: string) => () => doAction(v, actions.find((a) => a.id === id)!)
const reboots: [string, () => Promise<unknown>][] = [
  ['a button of its own', () => rebootAutopilot(v.key)], ['the Parameters page', () => askReboot(v)], ['Tools', rebootVehicle], ['FLY’s action', action('Preflight_Reboot_Shutdown')],
]

it.each(reboots)('%s asks once, with No as Enter’s answer, and says that it reboots', async (_, press) => {
  await press()
  expect(vi.mocked(dialogs.confirm).mock.calls).toEqual([[expect.objectContaining({ title: 'Reboot', danger: true })]])
  expect([sent, useToasts.getState().toasts.map((t) => t.title)]).toEqual([['vehicle.reboot'], ['The autopilot is rebooting']])
})
it.each([...reboots, ['Reboot Mass Storage', action('Reboot_Mass_Storage')], ['DFU Mode', dfuMode], ['Lock Up Autopilot', lockUpAutopilot]] as typeof reboots)('%s does nothing to an armed vehicle, and says why', async (_, press) => {
  at.armed = true
  await press()
  expect([sent, vi.mocked(dialogs.confirm).mock.calls]).toEqual([[], []])
  expect(dialogs.showMessage).toHaveBeenCalledWith(expect.any(String), 'Disarm the vehicle first.')
})
it('nor to one that was armed while it was asked', async () => {
  vi.mocked(dialogs.confirm).mockImplementationOnce(() => Promise.resolve((at.armed = true)))
  expect([await rebootAutopilot(v.key), sent]).toEqual([false, []])
})
it('no answer is a reboot, and a refusal is told', async () => {
  answer = { outcome: 'sent', text: 'Sent' }
  expect(await rebootAutopilot(v.key)).toBe(true)
  answer = { outcome: 'rejected', text: 'FAILED' }
  expect(await rebootAutopilot(v.key)).toBe(false)
  expect(vi.mocked(dialogs.showMessage).mock.calls).toEqual([['Reboot', 'The autopilot did not reboot: FAILED']])
})
it('there is one way to do it', () => {
  const src = join(import.meta.dirname, '../src')
  const found = readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('stores/fake') && readFileSync(join(src, f), 'utf8').includes("'vehicle.reboot'"))
  expect(found).toEqual(['shell/commands.ts'])
})
