/** SETUP's Web Tools: the websites for the hardware around the autopilot. TP InitialSetup.cs, ConfigWebPage.cs */
import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { can, inBrowser } from '../../../stores/browser.ts'
import { desktop } from '../../../stores/index.ts'

const site = (name: 'Am32' | 'TitanLrs' | 'Backpack' | 'EdgeTx' | 'ArduPilot') => lazy(async () => ({ default: (await import('./WebTool.tsx'))[name] }))
const page = (id: string, title: string, order: number, View: Page['View'], keywords: string): Page => ({ id, title, order, View, section: 'Web Tools', needs: 'none', keywords })
export const pages: Page[] = [
  // these two ask for a serial port, which a phone's browser has not either
  { ...page('am32', 'AM32', 510, site('Am32'), 'ESC configurator passthrough website'), shown: () => can.ports },
  { ...page('titanlrs', 'TitanLRS', 520, site('TitanLrs'), 'ELRS receiver transmitter flasher website'), shown: () => can.ports },
  page('backpack', 'Backpack', 530, site('Backpack'), 'ELRS WiFi telemetry 10.0.0.1 website'),
  page('edgetx', 'EdgeTX Buddy', 540, site('EdgeTx'), 'radio transmitter firmware flasher website'),
  {
    ...page('ardupilot-tools', 'ArduPilot Tools', 550, site('ArduPilot'), 'log finder filter PID review MAGFit hardware report DFU loader OSD website'),
    // none of its tools has a way back to their list
    again: () => { if (!inBrowser) desktop.call('webview.reload', { tool: 'ardupilot' }).catch(console.error) },
  },
]
