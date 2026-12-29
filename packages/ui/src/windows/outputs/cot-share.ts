/**
 * Share CoT to TAK: the Cursor on Target output runs while its switch is on, and it is on at first, as TAK's own apps tell the
 * local network where they are without being asked. Connection has the switch; the Cursor on Target window has it and where to.
 */
import { inBrowser } from '../../stores/browser.ts'
import { link } from '../../stores/clients.ts'
import { onSettings, readSetting } from '../../stores/settings.ts'
import { cotSettingsOf, cotTarget } from './cot-settings.ts'

export const COT_SHARE = 'CoT_share'
let following = false, busy = false, again = false
async function sync(): Promise<void> {
  if (busy) return void (again = true)
  busy = true
  try {
    const want = readSetting(COT_SHARE, true)
    const running = (await link.call('output.states', {})).find((s) => s.id === 'cot')?.running === true
    const to = cotTarget(readSetting)
    if (want && !running && typeof to !== 'string') await link.call('output.start', { id: 'cot', to, settings: cotSettingsOf(readSetting) })
    else if (!want && running) await link.call('output.stop', { id: 'cot' })
  } catch {
    // no network to send on: the output's state says so where the switch is
  } finally {
    busy = false
    if (again) {
      again = false
      void sync()
    }
  }
}
/** Once, by the main window. A browser has no way out to a network of TAK's. */
export function followCotShare(): void {
  if (following || inBrowser) return
  following = true
  let on = readSetting(COT_SHARE, true)
  onSettings(() => {
    const now = readSetting(COT_SHARE, true)
    if (now === on) return
    on = now
    void sync()
  })
  link.onAttach(() => void sync())
}
