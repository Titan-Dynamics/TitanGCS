// apart from the windows, so that the shell does not load them
import { useShortcut } from '../../shell/shortcuts.ts'
import { can } from '../../stores/browser.ts'
import { showWindow } from '../WindowHost.tsx'

/** TP MainV2.ProcessCmdKey's. */
export const useOutputKeys = (): void => useShortcut('Ctrl+G', 'Open the NMEA output', () => { if (can.ports) showWindow('nmea') })
