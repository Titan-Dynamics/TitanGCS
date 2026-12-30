import { rebootAutopilot } from '../shell/commands.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { connectLast, leave, useConnects } from '../stores/connect.ts'
import { connections, useSelectedVehicle } from '../stores/vehicles.ts'

/** TP's keys for the connection, on every screen. MainV2.cs ShortcutConnect, ShortcutOpenConnection, ShortcutReboot */
export function useConnectKeys(): void {
  const vehicle = useSelectedVehicle()
  const connected = () => connections().find((l) => l.id === vehicle?.linkId) ?? connections().find((l) => l.state === 'open')
  useShortcut('F12', 'Connect or disconnect', () => {
    const on = connected()
    if (on) return void leave(on.id)
    if (!useConnects.getState().list.length) void connectLast()
  })
  useShortcut('Ctrl+T', 'Open the connection without downloading the parameters', () => {
    if (!connected() && !useConnects.getState().list.length) void connectLast({ getParams: false })
  })
  useShortcut('Ctrl+R', 'Reboot the autopilot', () => { if (vehicle) void rebootAutopilot(vehicle.key) })
}
