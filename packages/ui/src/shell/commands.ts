import type { CommandResult, VehicleKey } from '@tgcs/core/api/link.ts'
import { confirm, isAsked, showMessage, showError } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { link } from '../stores/clients.ts'
import { readSetting } from '../stores/settings.ts'
import { readField, readMessages } from '../stores/vehicles.ts'
import { isMobile } from '../stores/form.ts'
import { askSlide, useTouchState } from './touch/state.ts'

const failed = (r: CommandResult) => r.outcome === 'rejected' || r.outcome === 'timeout'

const ARM_QUESTION = 'ArmVehicleConfirmation'
/** Whether arming asks first: on touch always, by a slide. */
export const armingAsks = (): boolean => isMobile() || isAsked(ARM_QUESTION)

/** TP ToolStripVehicleState.ArmButton_Click: asks before arming, and offers to force what the vehicle refused, with its reasons. `asked`: a slide has asked already. */
export async function armOrDisarm(vehicle: VehicleKey, asked = false): Promise<void> {
  const arm = !readField<boolean>('armed', vehicle)
  const action = arm ? 'Arm' : 'Disarm'
  // on touch a slide asks, whatever it was pressed on: arming's is under what there is to check
  if (isMobile() && !asked) {
    if (arm) return useTouchState.setState({ sheet: 'arm' })
    if (!(await askSlide('Slide to disarm', true)) || !readField<boolean>('armed', vehicle)) return
  }
  try {
    if (arm && !asked && !(await confirm({ title: 'Arm Vehicle', text: "Please confirm you'd like to ARM the vehicle.", action: 'Arm', showAgain: ARM_QUESTION }))) return
    const seen = new Set(readMessages(vehicle))
    const result = await link.call('vehicle.arm', { vehicle, arm, force: false })
    if (!failed(result)) return
    // forcing is for what the vehicle refused, as in TP: one that did not answer may have done it, and an answer has a number
    if (result.outcome === 'timeout') return await showMessage(`${action} failed`, `The vehicle didn't answer, and may have ${arm ? 'armed' : 'disarmed'} all the same. Look at its state before you try again.`)
    if (result.result === undefined) return await showMessage(`${action} failed`, result.text)
    const reasons = readMessages(vehicle).filter((m) => !seen.has(m)).map((m) => m.text)
    const force = await confirm({
      title: `${action} failed`, danger: true, action: `Force ${action}`,
      text: [...(reasons.length ? reasons : [result.text]), '', `Force ${action} can bypass safety checks, which can lead to the vehicle crashing and causing serious injuries.`, '', `Do you wish to Force ${action}?`].join('\n'),
    })
    if (!force) return
    const forced = await link.call('vehicle.arm', { vehicle, arm, force: true })
    if (failed(forced)) await showMessage('Error', `Error: command rejected by MAV\n${forced.text}`)
  } catch (e) {
    await showError('Failed to arm/disarm', e)
  }
}

/** For what restarts the autopilot or its link: false, with a message, while the vehicle is armed. */
export async function disarmed(vehicle: VehicleKey, title: string): Promise<boolean> {
  if (!readField<boolean>('armed', vehicle)) return true
  await showMessage(title, 'Disarm the vehicle first.')
  return false
}
/**
 * Every button that reboots an autopilot: not while it is armed, and after a question that Enter does not answer. `asked`: it was asked in
 * other words already. `quiet`: what called it says that it went. True when it reboots; one that gives no answer has gone down before it could.
 */
export async function rebootAutopilot(vehicle: VehicleKey, o: { text?: string; cancel?: string; asked?: boolean; quiet?: boolean } = {}): Promise<boolean> {
  const title = 'Reboot'
  try {
    if (!(await disarmed(vehicle, title))) return false
    if (!o.asked && (!(await confirm({ title, text: o.text ?? 'Reboot the autopilot?', action: 'Reboot', danger: true, ...(o.cancel !== undefined && { cancel: o.cancel }) })) || !(await disarmed(vehicle, title)))) return false
    const r = await link.call('vehicle.reboot', { vehicle, bootloader: false })
    if (failed(r)) {
      await showMessage(title, `The autopilot did not reboot: ${r.text}`)
      return false
    }
    if (!o.quiet) toast({ title: 'The autopilot is rebooting' })
    return true
  } catch (e) {
    await showError('The autopilot did not reboot', e)
    return false
  }
}

/** TP SetMode: asks first in a failsafe. `asked`: a slide has asked whether to change it, which leaves the failsafe's question. */
export async function setMode(vehicle: VehicleKey, mode: string, asked = false): Promise<void> {
  if (isMobile() && !asked) {
    // Loiter is one tap
    if (mode.toLowerCase() !== 'loiter' && !(await askSlide(`Slide to ${mode}`))) return
    asked = true
  }
  try {
    if (readField<boolean>('failsafe', vehicle) && !(await confirm({ title: 'Failsafe', text: 'In failsafe. Continue?', action: `Set ${mode}`, danger: true }))) return
    if (!asked && readSetting('ask_mode_change', false) && !(await confirm({ title: 'Change Mode', text: `Change the mode to ${mode}?`, action: `Set ${mode}` }))) return
    const result = await link.call('vehicle.setMode', { vehicle, mode })
    if (failed(result)) await showMessage(`The vehicle did not change to ${mode}`, result.text)
  } catch (e) {
    await showError('Failed to set mode', e)
  }
}
