import { rebootAutopilot } from '../shell/commands.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { connectLast, leave, useConnects } from '../stores/connect.ts'
import { useLinks, useSelectedVehicle } from '../stores/vehicles.ts'

/** TP's keys for the connection, on every screen. MainV2.cs ShortcutConnect, ShortcutOpenConnection, ShortcutReboot */
export function useConnectKeys(): void {
  const vehicle = useSelectedVehicle()
  useShortcut('F12', 'Connect or disconnect', () => {
    const open = vehicle ?? Object.values(useLinks.getState().links).find((l) => l.state === 'open')
    if (open) return void leave('linkId' in open ? open.linkId : open.id)
    if (!useConnects.getState().list.length) void connectLast()
  })
  useShortcut('Ctrl+T', 'Open the connection without downloading the parameters', () => {
    if (!vehicle && !useConnects.getState().list.length) void connectLast({ getParams: false })
  })
  useShortcut('Ctrl+R', 'Reboot the autopilot', () => { if (vehicle) void rebootAutopilot(vehicle.key) })
}
